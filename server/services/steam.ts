/**
 * Steam integration service (Steam Hunters / Exophase-grade).
 *
 * Key architectural upgrades over legacy lib/steam.ts & lib/steam-achievements.ts:
 *  1. One-click Steam OpenID 2.0 linking (100% keyless SteamID64 verification).
 *  2. Cached SteamID64 + Profile verification (`GetPlayerSummaries`,
 *     `GetSteamLevel`, `GetRecentlyPlayedGames`) with actionable privacy
 *     diagnostics ("Test Connection").
 *  3. Rate-limited, 429-resilient HTTP client (`resilientFetch` with Steam
 *     pacing + exponential backoff).
 *  4. Playtime tracking (`playtime_forever` + `playtime_2weeks`) saved onto
 *     Game rows and used for fast delta achievement syncing.
 *  5. Instant high-resolution Steam Library 600x900 portrait cover fallback so
 *     Steam imports look crisp immediately even without IGDB matches.
 *  6. Hidden Steam achievements flag preserved, localized `l=english` fallback
 *     when `GetSchemaForGame` is incomplete, and automatic status transitions.
 */

import { prisma } from "@/lib/prisma";
import { getSteamApiKey, getSettings } from "@/lib/settings";
import { getUserPrefs } from "@/lib/prefs";
import { resilientFetch, BadRequestError, UpstreamError } from "@/server/http";

const STEAM_API = "https://api.steampowered.com";
const STEAM_OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";
const STEAMID64_RE = /^\d{17}$/;

// --- Steam CDN Helpers --------------------------------------------------

const LEGACY_ICON_PATH = /^https?:\/\/[^/]+\/steamcommunity\/public\/images\/apps\//i;
const CURRENT_ICON_PREFIX =
  "https://shared.fastly.steamstatic.com/community_assets/images/apps/";

export function toHttpsSteamIcon(url: string | null): string | null {
  if (!url) return null;
  if (LEGACY_ICON_PATH.test(url)) {
    return url.replace(LEGACY_ICON_PATH, CURRENT_ICON_PREFIX);
  }
  return url.replace(/^http:\/\//i, "https://");
}

/** Official 2:3 vertical Steam library cover — crisp portrait aspect ratio matching GameVault cards. */
export function steamLibraryCoverUrl(appId: number): string {
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_600x900_2x.jpg`;
}

// --- Steam OpenID 2.0 (Keyless One-Click Account Linking) ---------------

export function buildSteamOpenIdUrl(returnTo: string, realm: string): string {
  const params = new URLSearchParams({
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "checkid_setup",
    "openid.return_to": returnTo,
    "openid.realm": realm,
    "openid.identity": "http://specs.openid.net/auth/2.0/identifier_select",
    "openid.claimed_id": "http://specs.openid.net/auth/2.0/identifier_select",
  });
  return `${STEAM_OPENID_ENDPOINT}?${params.toString()}`;
}

export async function verifySteamOpenIdCallback(
  searchParams: URLSearchParams
): Promise<string> {
  if (searchParams.get("openid.mode") !== "id_res") {
    throw new BadRequestError("Steam sign-in was cancelled or incomplete.");
  }

  const verifyBody = new URLSearchParams();
  for (const [k, v] of searchParams.entries()) {
    verifyBody.set(k, v);
  }
  verifyBody.set("openid.mode", "check_authentication");

  const res = await resilientFetch(STEAM_OPENID_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: verifyBody.toString(),
    timeoutMs: 15_000,
    retries: 1,
  });

  if (!res.ok) {
    throw new UpstreamError(`Steam OpenID verification failed (${res.status}).`);
  }

  const text = await res.text();
  if (!/is_valid\s*:\s*true/i.test(text)) {
    throw new BadRequestError("Steam OpenID signature could not be verified.");
  }

  const claimedId = searchParams.get("openid.claimed_id") ?? "";
  const match = claimedId.match(/^https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})\/?$/i);
  if (!match) {
    throw new UpstreamError("Steam returned an unexpected OpenID identity format.");
  }

  return match[1];
}

// --- Steam ID Resolution & Profile Fetching -----------------------------

export interface SteamOwnedGame {
  appId: number;
  name: string;
  playtimeMinutes: number;
  playtime2WeeksMinutes: number | null;
  lastPlayed: number | null; // unix seconds
}

export interface SteamPlayerSummary {
  steamId64: string;
  personaName: string;
  avatarUrl: string | null;
  profileUrl: string | null;
  visibility: number; // 3 = Public
}

export async function resolveSteamId(raw: string, apiKey: string): Promise<string> {
  const input = raw.trim();
  if (!input) throw new BadRequestError("No Steam ID set — connect Steam in Settings.");

  let candidate = input;
  const urlMatch = input.match(/steamcommunity\.com\/(?:profiles|id)\/([^/?#]+)/i);
  if (urlMatch) candidate = decodeURIComponent(urlMatch[1]);

  if (STEAMID64_RE.test(candidate)) return candidate;

  const url =
    `${STEAM_API}/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(apiKey)}` +
    `&vanityurl=${encodeURIComponent(candidate)}`;

  const res = await resilientFetch(url, { provider: "steam", timeoutMs: 15_000 });
  if (res.status === 401 || res.status === 403) {
    throw new UpstreamError("Steam rejected the Web API key — check it in Site Administration.");
  }
  if (!res.ok) {
    throw new UpstreamError(`Steam ResolveVanityURL returned ${res.status}.`);
  }
  const data: any = await res.json();
  if (data?.response?.success === 1 && data.response.steamid) {
    return String(data.response.steamid);
  }

  throw new BadRequestError(
    `Could not resolve "${candidate}" to a Steam account. Use "Sign in with Steam", or paste your 17-digit SteamID64 or full Steam profile URL.`
  );
}

export async function resolveSteamIdForUser(
  userId: string,
  apiKey: string
): Promise<string> {
  const prefs = await getUserPrefs(userId);
  if (!prefs.steamId) {
    throw new BadRequestError("No Steam account linked — link yours in Settings → Steam.");
  }
  if (prefs.steamId64 && STEAMID64_RE.test(prefs.steamId64) && prefs.steamId.trim() === prefs.steamId64) {
    return prefs.steamId64;
  }

  const resolved = await resolveSteamId(prefs.steamId, apiKey);
  if (resolved !== prefs.steamId64) {
    await prisma.userPrefs
      .update({ where: { userId }, data: { steamId64: resolved } })
      .catch(() => {});
  }
  return resolved;
}

export async function getSteamPlayerSummary(
  steamId64: string,
  apiKey: string
): Promise<SteamPlayerSummary | null> {
  const url =
    `${STEAM_API}/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(apiKey)}` +
    `&steamids=${encodeURIComponent(steamId64)}`;
  const res = await resilientFetch(url, { provider: "steam", timeoutMs: 15_000 });
  if (res.status === 401 || res.status === 403) {
    throw new UpstreamError("Steam rejected the Web API key — check it in Site Administration.");
  }
  if (!res.ok) return null;
  const data: any = await res.json();
  const p = data?.response?.players?.[0];
  if (!p) return null;
  return {
    steamId64: String(p.steamid ?? steamId64),
    personaName: String(p.personaname ?? steamId64),
    avatarUrl: p.avatarfull || p.avatarmedium || p.avatar || null,
    profileUrl: p.profileurl || `https://steamcommunity.com/profiles/${steamId64}`,
    visibility: Number(p.communityvisibilitystate ?? 1),
  };
}

export async function getSteamLevel(steamId64: string, apiKey: string): Promise<number | null> {
  try {
    const url =
      `${STEAM_API}/IPlayerService/GetSteamLevel/v1/?key=${encodeURIComponent(apiKey)}` +
      `&steamid=${encodeURIComponent(steamId64)}`;
    const res = await resilientFetch(url, { provider: "steam", timeoutMs: 10_000, retries: 1 });
    if (!res.ok) return null;
    const data: any = await res.json();
    const lvl = Number(data?.response?.player_level);
    return Number.isFinite(lvl) ? lvl : null;
  } catch {
    return null;
  }
}

export async function getOwnedGames(
  steamId64: string,
  apiKey: string
): Promise<SteamOwnedGame[]> {
  const url =
    `${STEAM_API}/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(apiKey)}` +
    `&steamid=${encodeURIComponent(steamId64)}` +
    `&include_appinfo=1&include_played_free_games=1&skip_unvetted_apps=false&format=json`;

  const res = await resilientFetch(url, { provider: "steam", timeoutMs: 25_000 });
  if (res.status === 401 || res.status === 403) {
    throw new UpstreamError("Steam rejected the Web API key — check it in Site Administration.");
  }
  if (!res.ok) {
    throw new UpstreamError(`Steam GetOwnedGames returned ${res.status}.`);
  }
  const data: any = await res.json();
  const response = data?.response;

  if (!response || (!("game_count" in response) && !Array.isArray(response.games))) {
    throw new UpstreamError(
      'Steam returned an empty library because your "Game details" privacy is not set to Public. Open Steam → Edit Profile → Privacy Settings and set "Game details" to Public (and untick "Always keep my total playtime private").'
    );
  }

  const games: any[] = Array.isArray(response.games) ? response.games : [];
  return games
    .map((g) => ({
      appId: Number(g?.appid),
      name: String(g?.name ?? "").trim(),
      playtimeMinutes: Number(g?.playtime_forever ?? 0) || 0,
      playtime2WeeksMinutes: Number(g?.playtime_2weeks ?? 0) || null,
      lastPlayed: Number(g?.rtime_last_played ?? 0) || null,
    }))
    .filter((g) => Number.isInteger(g.appId) && g.appId > 0 && g.name)
    .sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0) || b.playtimeMinutes - a.playtimeMinutes);
}

export async function getRecentlyPlayedGames(
  steamId64: string,
  apiKey: string
): Promise<SteamOwnedGame[]> {
  try {
    const url =
      `${STEAM_API}/IPlayerService/GetRecentlyPlayedGames/v1/?key=${encodeURIComponent(apiKey)}` +
      `&steamid=${encodeURIComponent(steamId64)}&count=50&format=json`;
    const res = await resilientFetch(url, { provider: "steam", timeoutMs: 15_000, retries: 1 });
    if (!res.ok) return [];
    const data: any = await res.json();
    const games: any[] = Array.isArray(data?.response?.games) ? data.response.games : [];
    return games
      .map((g) => ({
        appId: Number(g?.appid),
        name: String(g?.name ?? "").trim(),
        playtimeMinutes: Number(g?.playtime_forever ?? 0) || 0,
        playtime2WeeksMinutes: Number(g?.playtime_2weeks ?? 0) || null,
        lastPlayed: null,
      }))
      .filter((g) => Number.isInteger(g.appId) && g.appId > 0 && g.name);
  } catch {
    return [];
  }
}

// --- Connection Diagnostics ("Test Connection") -------------------------

export interface SteamConnectionDiagnostic {
  ok: boolean;
  steamId64: string;
  personaName: string;
  avatarUrl: string | null;
  profileUrl: string | null;
  steamLevel: number | null;
  profilePublic: boolean;
  gameDetailsPublic: boolean;
  totalOwnedGames: number | null;
  playedGames: number | null;
  totalPlaytimeHours: number | null;
  recentlyPlayedCount: number | null;
  privacyWarning: string | null;
}

export async function testSteamConnection(userId: string): Promise<SteamConnectionDiagnostic> {
  const [settings, apiKey, prefs] = await Promise.all([
    getSettings(),
    getSteamApiKey(),
    getUserPrefs(userId),
  ]);

  if (!settings.steamImportEnabled) {
    throw new BadRequestError("Steam integration is disabled in Site Administration.");
  }
  if (!apiKey) {
    throw new BadRequestError(
      "No Steam Web API key is configured. The site admin can add a free key in Settings → Admin → Integrations."
    );
  }
  if (!prefs.steamId) {
    throw new BadRequestError(
      'No Steam account linked yet. Click "Sign in with Steam" or enter your SteamID64 / profile URL.'
    );
  }

  const steamId64 = await resolveSteamId(prefs.steamId, apiKey);
  const [summary, level] = await Promise.all([
    getSteamPlayerSummary(steamId64, apiKey),
    getSteamLevel(steamId64, apiKey),
  ]);

  const profilePublic = (summary?.visibility ?? 1) === 3;
  let gameDetailsPublic = false;
  let totalOwnedGames: number | null = null;
  let playedGames: number | null = null;
  let totalPlaytimeHours: number | null = null;
  let recentlyPlayedCount: number | null = null;
  let privacyWarning: string | null = null;

  try {
    const [owned, recent] = await Promise.all([
      getOwnedGames(steamId64, apiKey),
      getRecentlyPlayedGames(steamId64, apiKey),
    ]);
    gameDetailsPublic = true;
    totalOwnedGames = owned.length;
    playedGames = owned.filter((g) => g.playtimeMinutes > 0).length;
    totalPlaytimeHours = Math.round(
      owned.reduce((acc, g) => acc + g.playtimeMinutes, 0) / 60
    );
    recentlyPlayedCount = recent.length;
  } catch (e: any) {
    privacyWarning = !profilePublic
      ? 'Your Steam profile itself is Private. Set "My profile" and "Game details" to Public at steamcommunity.com/my/edit/settings.'
      : e?.message ||
        'Your Steam "Game details" privacy is Private. Set "Game details" to Public at steamcommunity.com/my/edit/settings.';
  }

  await prisma.userPrefs
    .update({
      where: { userId },
      data: {
        steamId64,
        steamPersonaName: summary?.personaName ?? null,
        steamAvatarUrl: summary?.avatarUrl ?? null,
        steamProfileUrl: summary?.profileUrl ?? null,
        steamLevel: level,
        steamVisibility: summary?.visibility ?? null,
        steamLastConnectedAt: new Date(),
        steamLastError: privacyWarning,
      },
    })
    .catch(() => {});

  return {
    ok: profilePublic && gameDetailsPublic,
    steamId64,
    personaName: summary?.personaName ?? steamId64,
    avatarUrl: summary?.avatarUrl ?? null,
    profileUrl: summary?.profileUrl ?? `https://steamcommunity.com/profiles/${steamId64}`,
    steamLevel: level,
    profilePublic,
    gameDetailsPublic,
    totalOwnedGames,
    playedGames,
    totalPlaytimeHours,
    recentlyPlayedCount,
    privacyWarning,
  };
}

// --- Steam App List Search (Cross-Linking Non-Steam Games) --------------

export interface SteamAppEntry {
  appid: number;
  name: string;
}

export interface SteamAppMatch extends SteamAppEntry {
  exact: boolean;
}

const APP_LIST_TTL_MS = 7 * 24 * 3_600_000;

function normalizeAppEntries(apps: any[]): SteamAppEntry[] {
  return apps
    .map((a) => ({ appid: Number(a?.appid), name: String(a?.name ?? "").trim() }))
    .filter((a) => Number.isInteger(a.appid) && a.appid > 0 && a.name);
}

async function fetchAppListFromSteam(): Promise<SteamAppEntry[]> {
  const key = await getSteamApiKey();
  if (key) {
    const out: SteamAppEntry[] = [];
    let lastAppId = 0;
    for (let page = 0; page < 20; page++) {
      const url =
        `${STEAM_API}/IStoreService/GetAppList/v1/?key=${encodeURIComponent(key)}` +
        `&include_games=true&include_dlc=false&max_results=50000` +
        (lastAppId ? `&last_appid=${lastAppId}` : "");
      const res = await resilientFetch(url, { provider: "steam", timeoutMs: 30_000 });
      if (!res.ok) throw new UpstreamError(`Steam GetAppList returned ${res.status}.`);
      const data: any = await res.json();
      const apps: any[] = data?.response?.apps ?? [];
      out.push(...normalizeAppEntries(apps));
      if (!data?.response?.have_more_results || !data?.response?.last_appid) break;
      lastAppId = Number(data.response.last_appid);
      if (!Number.isInteger(lastAppId) || lastAppId <= 0) break;
    }
    return out;
  }

  const res = await resilientFetch(`${STEAM_API}/ISteamApps/GetAppList/v2/`, {
    provider: "steam",
    timeoutMs: 30_000,
  });
  if (!res.ok) {
    throw new UpstreamError(
      `Steam GetAppList returned ${res.status}. Add a Steam Web API key in Settings → Admin.`
    );
  }
  const data: any = await res.json();
  return normalizeAppEntries(data?.applist?.apps ?? []);
}

export async function getSteamAppList(opts: { force?: boolean } = {}): Promise<SteamAppEntry[]> {
  const cached = await prisma.steamAppCache.findUnique({ where: { id: "singleton" } });
  if (cached && !opts.force && Date.now() - cached.fetchedAt.getTime() < APP_LIST_TTL_MS) {
    const payload = cached.payload as any;
    if (Array.isArray(payload?.apps) && payload.apps.length > 0) return payload.apps;
  }

  const apps = await fetchAppListFromSteam();
  if (apps.length === 0) {
    throw new UpstreamError("Steam returned an empty app list — try again shortly.");
  }
  await prisma.steamAppCache.upsert({
    where: { id: "singleton" },
    create: { id: "singleton", payload: { apps } as any, fetchedAt: new Date() },
    update: { payload: { apps } as any, fetchedAt: new Date() },
  });
  return apps;
}

function normalizeAppName(raw: string): string {
  return String(raw ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[™®©]/g, "")
    .replace(/\bthe\b/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function searchSteamAppList(
  query: string,
  apps: SteamAppEntry[],
  limit = 12
): SteamAppMatch[] {
  const target = normalizeAppName(query);
  if (!target) return [];

  const exact: SteamAppMatch[] = [];
  const partial: SteamAppMatch[] = [];

  for (const app of apps) {
    const n = normalizeAppName(app.name);
    if (!n) continue;
    if (n === target) exact.push({ ...app, exact: true });
    else if (n.length > 2 && (n.includes(target) || target.includes(n))) {
      partial.push({ ...app, exact: false });
    }
  }

  partial.sort((a, b) => a.name.length - b.name.length);
  return [...exact, ...partial].slice(0, limit);
}

// --- Steam Achievements Sync --------------------------------------------

export interface AchievementRow {
  apiName: string;
  sortOrder: number;
  name: string;
  description: string | null;
  iconUrl: string | null;
  iconGrayUrl: string | null;
  globalPct: number | null;
  hidden: boolean;
  earned: boolean;
  earnedAt: string | null;
}

async function fetchSchema(appId: number, apiKey: string) {
  const url =
    `${STEAM_API}/ISteamUserStats/GetSchemaForGame/v2/?key=${encodeURIComponent(apiKey)}` +
    `&appid=${appId}&l=english`;
  const res = await resilientFetch(url, { provider: "steam", timeoutMs: 20_000 });
  if (res.status === 400 || res.status === 403) return [];
  if (!res.ok) throw new UpstreamError(`Steam GetSchemaForGame returned ${res.status}.`);
  const data: any = await res.json();
  const list: any[] = data?.game?.availableGameStats?.achievements ?? [];
  return list.map((a, i) => ({
    apiName: String(a?.name ?? "").trim(),
    sortOrder: i,
    name: String(a?.displayName ?? a?.name ?? "Unknown achievement"),
    description: a?.description ? String(a.description) : null,
    iconUrl: toHttpsSteamIcon(a?.icon ?? null),
    iconGrayUrl: toHttpsSteamIcon(a?.icongray ?? null),
    hidden: Boolean(a?.hidden),
  }));
}

async function fetchEarned(appId: number, steamId64: string, apiKey: string) {
  const url =
    `${STEAM_API}/ISteamUserStats/GetPlayerAchievements/v1/?key=${encodeURIComponent(apiKey)}` +
    `&steamid=${encodeURIComponent(steamId64)}&appid=${appId}&l=english`;
  const map = new Map<
    string,
    { achieved: boolean; unlocktime: number; name?: string; description?: string }
  >();
  try {
    const res = await resilientFetch(url, { provider: "steam", timeoutMs: 20_000 });
    if (!res.ok) return map;
    const data: any = await res.json();
    if (!data?.playerstats?.success) return map;
    for (const a of (data.playerstats.achievements ?? []) as any[]) {
      const apiName = String(a?.apiname ?? "").trim();
      if (apiName) {
        map.set(apiName, {
          achieved: !!a?.achieved,
          unlocktime: Number(a?.unlocktime ?? 0),
          name: a?.name ? String(a.name) : undefined,
          description: a?.description ? String(a.description) : undefined,
        });
      }
    }
  } catch {
    // Normal for unowned / cross-linked apps.
  }
  return map;
}

async function fetchGlobalPct(appId: number): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  try {
    const res = await resilientFetch(
      `${STEAM_API}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appId}`,
      { provider: "steam", timeoutMs: 15_000, retries: 1 }
    );
    if (!res.ok) return map;
    const data: any = await res.json();
    for (const a of (data?.achievementpercentages?.achievements ?? []) as any[]) {
      const name = String(a?.name ?? "").trim();
      const pct = Number(a?.percent);
      if (name && Number.isFinite(pct)) map.set(name, pct);
    }
  } catch {
    // Rarity is optional.
  }
  return map;
}

interface RichGameAchievement {
  apiName: string;
  name: string;
  description: string | null;
  hidden: boolean;
  iconUrl: string | null;
  iconGrayUrl: string | null;
  globalPct: number | null;
}

function normalizeGameAchievementIcon(appId: number, raw: unknown): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return toHttpsSteamIcon(s);
  return `https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/${appId}/${s}`;
}

/**
 * Fetches Steam's IPlayerService/GetGameAchievements/v1 endpoint, which — unlike
 * GetSchemaForGame/v2 and GetPlayerAchievements/v1 — includes `localized_desc`
 * even for locked hidden achievements.
 */
async function fetchGameAchievements(
  appId: number,
  apiKey: string
): Promise<{ list: RichGameAchievement[]; byApiName: Map<string, RichGameAchievement>; byName: Map<string, RichGameAchievement> }> {
  const byApiName = new Map<string, RichGameAchievement>();
  const byName = new Map<string, RichGameAchievement>();
  const list: RichGameAchievement[] = [];

  const urls = [
    `${STEAM_API}/IPlayerService/GetGameAchievements/v1/?appid=${appId}&language=english`,
    ...(apiKey
      ? [`${STEAM_API}/IPlayerService/GetGameAchievements/v1/?key=${encodeURIComponent(apiKey)}&appid=${appId}&language=english`]
      : []),
  ];

  for (const url of urls) {
    try {
      const res = await resilientFetch(url, { provider: "steam", timeoutMs: 20_000, retries: 1 });
      if (!res.ok) continue;
      const data: any = await res.json();
      const rawList: any[] = data?.response?.achievements ?? [];
      if (!Array.isArray(rawList) || rawList.length === 0) continue;

      for (const a of rawList) {
        const apiName = String(a?.internal_name ?? a?.name ?? "").trim();
        const name = String(a?.localized_name ?? a?.name ?? "").trim();
        const desc = String(a?.localized_desc ?? a?.description ?? "").trim() || null;
        const pctRaw = a?.player_percent_unlocked;
        const pct = pctRaw != null ? Number(pctRaw) : NaN;
        const item: RichGameAchievement = {
          apiName,
          name: name || apiName || "Unknown achievement",
          description: desc,
          hidden: Boolean(a?.hidden),
          iconUrl: normalizeGameAchievementIcon(appId, a?.icon),
          iconGrayUrl: normalizeGameAchievementIcon(appId, a?.icon_gray ?? a?.icongray),
          globalPct: Number.isFinite(pct) ? pct : null,
        };
        list.push(item);
        if (apiName) byApiName.set(apiName, item);
        if (name) byName.set(name.toLowerCase(), item);
      }
      break;
    } catch {
      // Optional supplemental enrichment — fall back gracefully to GetSchemaForGame.
    }
  }

  return { list, byApiName, byName };
}

export async function syncSteamAchievements(
  appId: number,
  steamId64: string,
  apiKey: string
): Promise<AchievementRow[]> {
  const [schema, rich, earned, globalPct] = await Promise.all([
    fetchSchema(appId, apiKey),
    fetchGameAchievements(appId, apiKey),
    fetchEarned(appId, steamId64, apiKey),
    fetchGlobalPct(appId),
  ]);

  if (schema.length === 0 && rich.list.length > 0) {
    return rich.list.map((r, i) => {
      const e = r.apiName ? earned.get(r.apiName) : undefined;
      return {
        apiName: r.apiName || `ach_${i}`,
        sortOrder: i,
        name: r.name,
        description: r.description || e?.description || null,
        iconUrl: r.iconUrl,
        iconGrayUrl: r.iconGrayUrl,
        globalPct: (r.apiName ? globalPct.get(r.apiName) : undefined) ?? r.globalPct ?? null,
        hidden: r.hidden,
        earned: !!e?.achieved,
        earnedAt: e?.achieved && e.unlocktime > 0 ? new Date(e.unlocktime * 1000).toISOString() : null,
      };
    });
  }

  if (schema.length === 0 && earned.size > 0) {
    // Fallback when GetSchemaForGame is sparse/delisted but GetPlayerAchievements has full localized rows.
    let i = 0;
    return Array.from(earned.entries()).map(([apiName, e]) => ({
      apiName,
      sortOrder: i++,
      name: e.name || apiName,
      description: e.description || null,
      iconUrl: null,
      iconGrayUrl: null,
      globalPct: globalPct.get(apiName) ?? null,
      hidden: false,
      earned: e.achieved,
      earnedAt: e.achieved && e.unlocktime > 0 ? new Date(e.unlocktime * 1000).toISOString() : null,
    }));
  }

  return schema.map((s) => {
    const e = earned.get(s.apiName);
    const r = rich.byApiName.get(s.apiName) ?? rich.byName.get(s.name.toLowerCase());
    return {
      ...s,
      description: s.description || r?.description || e?.description || null,
      iconUrl: s.iconUrl || r?.iconUrl || null,
      iconGrayUrl: s.iconGrayUrl || r?.iconGrayUrl || null,
      hidden: s.hidden || !!r?.hidden,
      globalPct: globalPct.get(s.apiName) ?? r?.globalPct ?? null,
      earned: !!e?.achieved,
      earnedAt: e?.achieved && e.unlocktime > 0 ? new Date(e.unlocktime * 1000).toISOString() : null,
    };
  });
}

export interface ApplyAchievementResult {
  gameId: string;
  appId: number;
  achievementCount: number;
  earnedCount: number;
}

export async function applyAchievementSync(
  gameId: string,
  appId: number,
  steamId64: string,
  apiKey: string,
  opts: { playtimeMinutes?: number | null; playtime2WeeksMinutes?: number | null; lastPlayedAt?: Date | null } = {}
): Promise<ApplyAchievementResult> {
  const [rows, game] = await Promise.all([
    syncSteamAchievements(appId, steamId64, apiKey),
    prisma.game.findUnique({
      where: { id: gameId },
      select: { playStatus: true, playtimeMinutes: true, lastPlayedAt: true, steamAppId: true },
    }),
  ]);

  const earnedCount = rows.filter((r) => r.earned).length;
  const allEarned = rows.length > 0 && earnedCount === rows.length;

  let playStatus: string | undefined;
  if (allEarned) {
    playStatus = "platinum";
  } else if (game?.playStatus === "platinum") {
    playStatus = earnedCount > 0 ? "in_progress" : "unplayed";
  } else if (game?.playStatus === "unplayed" && earnedCount > 0 && game?.steamAppId) {
    playStatus = "in_progress";
  }

  const effectivePlaytime = opts.playtimeMinutes ?? game?.playtimeMinutes ?? null;

  await prisma.$transaction([
    prisma.achievement.deleteMany({ where: { gameId } }),
    prisma.achievement.createMany({
      data: rows.map((r) => ({
        gameId,
        steamApiName: r.apiName,
        sortOrder: r.sortOrder,
        name: r.name,
        description: r.description,
        iconUrl: r.iconUrl,
        iconGrayUrl: r.iconGrayUrl,
        globalPct: r.globalPct,
        hidden: r.hidden,
        earned: r.earned,
        earnedAt: r.earnedAt ? new Date(r.earnedAt) : null,
      })),
    }),
    prisma.game.update({
      where: { id: gameId },
      data: {
        steamAchievementsAppId: appId,
        steamAchievementsSyncedAt: new Date(),
        ...(effectivePlaytime != null ? { steamLastSyncedPlaytime: effectivePlaytime } : {}),
        ...(opts.playtimeMinutes != null ? { playtimeMinutes: opts.playtimeMinutes } : {}),
        ...(opts.playtime2WeeksMinutes !== undefined
          ? { playtime2WeeksMinutes: opts.playtime2WeeksMinutes }
          : {}),
        ...(opts.lastPlayedAt ? { lastPlayedAt: opts.lastPlayedAt } : {}),
        ...(playStatus ? { playStatus } : {}),
      },
    }),
  ]);

  return { gameId, appId, achievementCount: rows.length, earnedCount };
}
