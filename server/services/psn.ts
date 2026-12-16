/**
 * PlayStation Network integration service (Exophase / PSNProfiles-grade).
 *
 * Key architectural upgrades over the legacy lib/psn.ts:
 *  1. Persistent OAuth2 token caching + automatic refresh via
 *     `exchangeRefreshTokenForAuthTokens` (eliminates repeated NPSSO logins
 *     that previously triggered Sony rate-limiting & token lockouts).
 *  2. In-process mutex per credential owner so parallel workers never race
 *     token refreshes.
 *  3. Optional shared instance-wide PSN service token (Settings.sharedPsnNpsso),
 *     allowing users to connect with just their public PSN Online ID.
 *  4. Cached accountId + avatar resolution on UserPrefs.
 *  5. Playtime + last-played enrichment via `getUserPlayedGames` (ISO-8601
 *     duration parsing) alongside full paginated `getUserTitles`.
 *  6. Paginated trophy list syncing (`limit: 800`), trophy DLC group names via
 *     `getTitleTrophyGroups`, rarity tiers, and try/catch fallback between
 *     `trophy` (PS4/PS3/Vita) and `trophy2` (PS5).
 *  7. Connection diagnostics (`testPsnConnection`) for Settings UI.
 */

import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { getUserPrefs } from "@/lib/prefs";
import { acquireRateSlot, runWithTimeout, UpstreamError, BadRequestError } from "@/server/http";

// --- Dynamic psn-api loader (kept external from Next.js webpack bundle) --

interface PsnApiModule {
  exchangeNpssoForAccessCode: (npsso: string) => Promise<string>;
  exchangeAccessCodeForAuthTokens: (code: string) => Promise<{
    accessToken: string;
    expiresIn: number;
    refreshToken: string;
    refreshTokenExpiresIn: number;
  }>;
  exchangeRefreshTokenForAuthTokens?: (refreshToken: string) => Promise<{
    accessToken: string;
    expiresIn: number;
    refreshToken: string;
    refreshTokenExpiresIn: number;
  }>;
  getUserTitles: (
    auth: { accessToken: string },
    accountId: string,
    options?: { limit?: number; offset?: number }
  ) => Promise<any>;
  getUserPlayedGames?: (
    auth: { accessToken: string },
    accountId: string,
    options?: { limit?: number; offset?: number }
  ) => Promise<any>;
  getTitleTrophies: (
    auth: { accessToken: string },
    npCommunicationId: string,
    trophyGroupId: string,
    options?: { npServiceName?: "trophy" | "trophy2"; limit?: number; offset?: number }
  ) => Promise<any>;
  getTitleTrophyGroups?: (
    auth: { accessToken: string },
    npCommunicationId: string,
    options?: { npServiceName?: "trophy" | "trophy2" }
  ) => Promise<any>;
  getUserTrophiesEarnedForTitle: (
    auth: { accessToken: string },
    accountId: string,
    npCommunicationId: string,
    trophyGroupId: string,
    options?: { npServiceName?: "trophy" | "trophy2"; limit?: number; offset?: number }
  ) => Promise<any>;
  getProfileFromUserName?: (auth: { accessToken: string }, userName: string) => Promise<any>;
  getProfileFromAccountId?: (auth: { accessToken: string }, accountId: string) => Promise<any>;
  makeUniversalSearch?: (
    auth: { accessToken: string },
    term: string,
    domain: string
  ) => Promise<any>;
  getUserTrophyProfileSummary?: (
    auth: { accessToken: string },
    accountId: string
  ) => Promise<any>;
}

let cachedPsnModule: PsnApiModule | null = null;

async function loadPsnApi(): Promise<PsnApiModule> {
  if (cachedPsnModule) return cachedPsnModule;
  const mod: any = await import("psn-api");
  for (const fn of [
    "exchangeNpssoForAccessCode",
    "exchangeAccessCodeForAuthTokens",
    "getUserTitles",
    "getTitleTrophies",
    "getUserTrophiesEarnedForTitle",
  ]) {
    if (typeof mod[fn] !== "function") {
      throw new UpstreamError(`psn-api is missing ${fn}() — check installed package version.`);
    }
  }
  cachedPsnModule = mod as PsnApiModule;
  return cachedPsnModule;
}

// --- In-process OAuth refresh mutex per credential owner -----------------

const globalLocks = globalThis as unknown as {
  __gvPsnTokenLocks?: Map<string, Promise<string>>;
};
const tokenLocks = globalLocks.__gvPsnTokenLocks ?? new Map<string, Promise<string>>();
globalLocks.__gvPsnTokenLocks = tokenLocks;

const TOKEN_SAFETY_BUFFER_MS = 5 * 60 * 1000; // refresh 5m before expiry

export interface PsnSession {
  accessToken: string;
  accountId: string;
  onlineId: string;
  mode: "personal" | "shared";
  userId: string;
  tokenExpiresAt: Date | null;
}

export interface PsnCredentials {
  psnEnabled: boolean;
  psnOnlineId: string | null;
  psnNpsso: string | null;
}

/**
 * Resolves a valid, cached/refreshed PSN OAuth2 access token for either a
 * user's personal NPSSO or the instance's shared PSN service account.
 */
async function getAccessTokenForOwner(opts: {
  ownerKey: string;
  npsso: string;
  cachedAccessToken: string | null;
  cachedAccessTokenExpiresAt: Date | null;
  cachedRefreshToken: string | null;
  cachedRefreshTokenExpiresAt: Date | null;
  forceRefresh?: boolean;
  persist: (tokens: {
    accessToken: string;
    accessTokenExpiresAt: Date;
    refreshToken: string | null;
    refreshTokenExpiresAt: Date | null;
    lastError: string | null;
  }) => Promise<void>;
  persistError: (message: string) => Promise<void>;
}): Promise<{ accessToken: string; expiresAt: Date }> {
  const now = Date.now();
  if (
    !opts.forceRefresh &&
    opts.cachedAccessToken &&
    opts.cachedAccessTokenExpiresAt &&
    opts.cachedAccessTokenExpiresAt.getTime() - TOKEN_SAFETY_BUFFER_MS > now
  ) {
    return {
      accessToken: opts.cachedAccessToken,
      expiresAt: opts.cachedAccessTokenExpiresAt,
    };
  }

  // Deduplicate concurrent refreshes for the same credential owner.
  const existingLock = tokenLocks.get(opts.ownerKey);
  if (existingLock) {
    const token = await existingLock;
    return { accessToken: token, expiresAt: new Date(Date.now() + 50 * 60 * 1000) };
  }

  let resolvedExpiry = new Date(Date.now() + 55 * 60 * 1000);

  const work = (async (): Promise<string> => {
    const api = await loadPsnApi();
    await acquireRateSlot("psn");

    // 1. Prefer OAuth refresh token if still valid (avoids NPSSO endpoint entirely).
    const canRefresh =
      opts.cachedRefreshToken &&
      typeof api.exchangeRefreshTokenForAuthTokens === "function" &&
      (!opts.cachedRefreshTokenExpiresAt ||
        opts.cachedRefreshTokenExpiresAt.getTime() - TOKEN_SAFETY_BUFFER_MS > Date.now());

    if (canRefresh) {
      try {
        const refreshed = await runWithTimeout(
          api.exchangeRefreshTokenForAuthTokens!(opts.cachedRefreshToken!),
          15_000,
          "PSN token refresh"
        );
        const accessExpires = new Date(Date.now() + Math.max(60, Number(refreshed.expiresIn || 3600)) * 1000);
        const refreshExpires = refreshed.refreshTokenExpiresIn
          ? new Date(Date.now() + Number(refreshed.refreshTokenExpiresIn) * 1000)
          : opts.cachedRefreshTokenExpiresAt;
        resolvedExpiry = accessExpires;

        await opts.persist({
          accessToken: refreshed.accessToken,
          accessTokenExpiresAt: accessExpires,
          refreshToken: refreshed.refreshToken || opts.cachedRefreshToken,
          refreshTokenExpiresAt: refreshExpires,
          lastError: null,
        });
        return refreshed.accessToken;
      } catch {
        // Fall through to full NPSSO exchange if refresh token was revoked/expired.
      }
    }

    // 2. Full NPSSO -> access code -> OAuth2 tokens exchange.
    let accessCode: string;
    try {
      await acquireRateSlot("psn");
      accessCode = await runWithTimeout(
        api.exchangeNpssoForAccessCode(opts.npsso.trim()),
        15_000,
        "PSN NPSSO exchange"
      );
    } catch (e: any) {
      const msg =
        "PlayStation NPSSO token was rejected or expired. Sign in at playstation.com, grab a fresh 64-character NPSSO value from ca.account.sony.com/api/v1/ssocookie, and save it in Settings.";
      await opts.persistError(msg).catch(() => {});
      throw new UpstreamError(msg, e?.message);
    }

    try {
      await acquireRateSlot("psn");
      const tokens = await runWithTimeout(
        api.exchangeAccessCodeForAuthTokens(accessCode),
        15_000,
        "PSN token exchange"
      );
      const accessExpires = new Date(Date.now() + Math.max(60, Number(tokens.expiresIn || 3600)) * 1000);
      const refreshExpires = tokens.refreshTokenExpiresIn
        ? new Date(Date.now() + Number(tokens.refreshTokenExpiresIn) * 1000)
        : new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
      resolvedExpiry = accessExpires;

      await opts.persist({
        accessToken: tokens.accessToken,
        accessTokenExpiresAt: accessExpires,
        refreshToken: tokens.refreshToken || null,
        refreshTokenExpiresAt: refreshExpires,
        lastError: null,
      });
      return tokens.accessToken;
    } catch (e: any) {
      const msg = `PlayStation OAuth exchange failed: ${e?.message || e}`;
      await opts.persistError(msg).catch(() => {});
      throw new UpstreamError(msg);
    }
  })();

  tokenLocks.set(opts.ownerKey, work);
  try {
    const accessToken = await work;
    return { accessToken, expiresAt: resolvedExpiry };
  } finally {
    tokenLocks.delete(opts.ownerKey);
  }
}

/**
 * Resolves a full authenticated PSN session for a user, automatically picking
 * personal NPSSO first, then the admin's shared instance PSN token if enabled.
 */
export async function getPsnSession(
  userId: string,
  opts: { forceRefresh?: boolean } = {}
): Promise<PsnSession> {
  const [prefs, settings] = await Promise.all([getUserPrefs(userId), getSettings()]);

  const hasPersonal = !!prefs.psnNpsso?.trim();
  const hasShared = !!(settings.sharedPsnEnabled && settings.sharedPsnNpsso?.trim());

  if (!prefs.psnEnabled) {
    throw new BadRequestError("PlayStation sync is turned off in Settings.");
  }

  if (!hasPersonal && !hasShared) {
    throw new BadRequestError(
      "No PlayStation NPSSO token is configured. Add your personal NPSSO token in Settings → PlayStation, or ask your admin to configure a shared PlayStation token."
    );
  }

  const mode: "personal" | "shared" = hasPersonal ? "personal" : "shared";
  const onlineId = (prefs.psnOnlineId ?? "").trim();

  if (mode === "shared" && !onlineId) {
    throw new BadRequestError(
      "Enter your PlayStation Online ID in Settings → PlayStation to sync via the shared PlayStation connection."
    );
  }

  const { accessToken, expiresAt } =
    mode === "personal"
      ? await getAccessTokenForOwner({
          ownerKey: `user:${userId}`,
          npsso: prefs.psnNpsso!,
          cachedAccessToken: prefs.psnAccessToken,
          cachedAccessTokenExpiresAt: prefs.psnAccessTokenExpiresAt,
          cachedRefreshToken: prefs.psnRefreshToken,
          cachedRefreshTokenExpiresAt: prefs.psnRefreshTokenExpiresAt,
          forceRefresh: opts.forceRefresh,
          persist: async (t) => {
            await prisma.userPrefs.update({
              where: { userId },
              data: {
                psnAccessToken: t.accessToken,
                psnAccessTokenExpiresAt: t.accessTokenExpiresAt,
                psnRefreshToken: t.refreshToken,
                psnRefreshTokenExpiresAt: t.refreshTokenExpiresAt,
                psnLastError: t.lastError,
              },
            });
          },
          persistError: async (message) => {
            await prisma.userPrefs.update({
              where: { userId },
              data: { psnLastError: message },
            });
          },
        })
      : await getAccessTokenForOwner({
          ownerKey: "shared:singleton",
          npsso: settings.sharedPsnNpsso!,
          cachedAccessToken: settings.sharedPsnAccessToken,
          cachedAccessTokenExpiresAt: settings.sharedPsnAccessTokenExpiresAt,
          cachedRefreshToken: settings.sharedPsnRefreshToken,
          cachedRefreshTokenExpiresAt: settings.sharedPsnRefreshTokenExpiresAt,
          forceRefresh: opts.forceRefresh,
          persist: async (t) => {
            await prisma.settings.update({
              where: { id: "singleton" },
              data: {
                sharedPsnAccessToken: t.accessToken,
                sharedPsnAccessTokenExpiresAt: t.accessTokenExpiresAt,
                sharedPsnRefreshToken: t.refreshToken,
                sharedPsnRefreshTokenExpiresAt: t.refreshTokenExpiresAt,
                sharedPsnLastError: t.lastError,
              },
            });
          },
          persistError: async (message) => {
            await prisma.settings.update({
              where: { id: "singleton" },
              data: { sharedPsnLastError: message },
            });
          },
        });

  const accountId = await resolveAccountId({
    accessToken,
    onlineId,
    cachedAccountId: prefs.psnAccountId,
    mode,
    userId,
    forceLookup: opts.forceRefresh,
  });

  return {
    accessToken,
    accountId,
    onlineId,
    mode,
    userId,
    tokenExpiresAt: expiresAt,
  };
}

async function resolveAccountId(opts: {
  accessToken: string;
  onlineId: string;
  cachedAccountId: string | null;
  mode: "personal" | "shared";
  userId: string;
  forceLookup?: boolean;
}): Promise<string> {
  const name = opts.onlineId.trim();
  if (!name) {
    if (opts.mode === "shared") {
      throw new BadRequestError("PSN Online ID is required when using the shared PlayStation token.");
    }
    return "me";
  }

  if (!opts.forceLookup && opts.cachedAccountId && opts.cachedAccountId !== "me") {
    return opts.cachedAccountId;
  }

  const api = await loadPsnApi();
  const auth = { accessToken: opts.accessToken };

  // 1. Exact username lookup.
  if (api.getProfileFromUserName) {
    try {
      await acquireRateSlot("psn");
      const r: any = await runWithTimeout(
        api.getProfileFromUserName(auth, name),
        12_000,
        "PSN profile lookup"
      );
      const id = r?.profile?.accountId ?? r?.accountId;
      const avatar =
        r?.profile?.avatarUrls?.[0]?.avatarUrl ??
        r?.profile?.personalDetail?.profilePictureUrls?.[0]?.profilePictureUrl ??
        null;
      if (id) {
        const accountId = String(id);
        await prisma.userPrefs
          .update({
            where: { userId: opts.userId },
            data: { psnAccountId: accountId, ...(avatar ? { psnAvatarUrl: avatar } : {}) },
          })
          .catch(() => {});
        return accountId;
      }
    } catch {
      /* fall through to universal search */
    }
  }

  // 2. Universal search with exact case-insensitive Online ID matching first.
  if (api.makeUniversalSearch) {
    try {
      await acquireRateSlot("psn");
      const s: any = await runWithTimeout(
        api.makeUniversalSearch(auth, name, "SocialAllAccounts"),
        12_000,
        "PSN account search"
      );
      const results: any[] = s?.domainResponses?.[0]?.results ?? [];
      const exact = results.find(
        (r) => String(r?.socialMetadata?.onlineId ?? "").toLowerCase() === name.toLowerCase()
      );
      const pick = exact ?? results[0];
      const id = pick?.socialMetadata?.accountId ?? pick?.accountId;
      const avatar = pick?.socialMetadata?.avatarUrl ?? null;
      if (id) {
        const accountId = String(id);
        await prisma.userPrefs
          .update({
            where: { userId: opts.userId },
            data: { psnAccountId: accountId, ...(avatar ? { psnAvatarUrl: avatar } : {}) },
          })
          .catch(() => {});
        return accountId;
      }
    } catch {
      /* fall through */
    }
  }

  if (opts.mode === "shared") {
    throw new UpstreamError(
      `Could not find PlayStation account "${name}". Double-check the spelling of your PSN Online ID and make sure your PSN profile is searchable.`
    );
  }

  return "me";
}

// --- Connection Diagnostics ("Test Connection") -------------------------

export interface PsnConnectionDiagnostic {
  ok: boolean;
  mode: "personal" | "shared";
  onlineId: string;
  accountId: string;
  avatarUrl: string | null;
  trophyLevel: number | null;
  progress: number | null;
  tier: number | null;
  earned: TrophyCounts | null;
  totalTrophies: number | null;
  totalTitles: number | null;
  tokenExpiresAt: string | null;
  privacyWarning: string | null;
  error?: string;
}

export async function testPsnConnection(userId: string): Promise<PsnConnectionDiagnostic> {
  const session = await getPsnSession(userId, { forceRefresh: true });
  const api = await loadPsnApi();
  const auth = { accessToken: session.accessToken };

  let onlineId = session.onlineId;
  let avatarUrl: string | null = null;

  if (api.getProfileFromAccountId && session.accountId !== "me") {
    try {
      await acquireRateSlot("psn");
      const prof: any = await runWithTimeout(
        api.getProfileFromAccountId(auth, session.accountId),
        12_000,
        "PSN profile fetch"
      );
      if (prof?.onlineId) onlineId = String(prof.onlineId);
      const avatars: any[] = prof?.avatars ?? [];
      const largest = avatars.find((a) => a.size === "xl" || a.size === "l") ?? avatars[0];
      avatarUrl = largest?.url ?? null;
    } catch {
      /* optional profile enrichment */
    }
  }

  let summary: PsnTrophySummary | null = null;
  let totalTitles: number | null = null;
  let privacyWarning: string | null = null;

  try {
    summary = await fetchPsnTrophySummaryWithSession(session);
  } catch (e: any) {
    privacyWarning =
      "Authenticated with PlayStation, but could not read trophy summary — set your PlayStation 'Gaming History' privacy to Anyone.";
  }

  try {
    await acquireRateSlot("psn");
    const sample = await runWithTimeout(
      api.getUserTitles(auth, session.accountId, { limit: 1, offset: 0 }),
      15_000,
      "PSN title check"
    );
    totalTitles = Number(sample?.totalItemCount ?? sample?.trophyTitles?.length ?? 0);
  } catch {
    privacyWarning =
      "Authenticated with PlayStation, but Sony denied reading your trophy titles. Set PSN Settings → Privacy → Gaming History to Anyone.";
  }

  const now = new Date();
  await prisma.userPrefs
    .update({
      where: { userId },
      data: {
        ...(avatarUrl ? { psnAvatarUrl: avatarUrl } : {}),
        ...(summary ? { psnTrophySummary: summary as any, psnTrophySummaryAt: now } : {}),
        psnLastConnectedAt: now,
        psnLastError: privacyWarning,
      },
    })
    .catch(() => {});

  return {
    ok: !privacyWarning,
    mode: session.mode,
    onlineId: onlineId || "Authenticated Account",
    accountId: session.accountId,
    avatarUrl,
    trophyLevel: summary?.trophyLevel ?? null,
    progress: summary?.progress ?? null,
    tier: summary?.tier ?? null,
    earned: summary
      ? {
          bronze: summary.bronze,
          silver: summary.silver,
          gold: summary.gold,
          platinum: summary.platinum,
        }
      : null,
    totalTrophies: summary?.total ?? null,
    totalTitles,
    tokenExpiresAt: session.tokenExpiresAt?.toISOString() ?? null,
    privacyWarning,
  };
}

// --- Playtime ISO-8601 duration parser (e.g. "PT228H56M33S") ------------

export function parseIsoDurationToMinutes(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== "string") return null;
  const m = iso.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
  if (!m) return null;
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  const total = days * 1440 + hours * 60 + mins + Math.round(secs / 60);
  return total > 0 ? total : null;
}

// --- Discovery: list all PSN trophy titles + merge playtime -------------

export interface TrophyCounts {
  bronze: number;
  silver: number;
  gold: number;
  platinum: number;
}

export interface PsnTitleSummary {
  npCommunicationId: string;
  npServiceName: "trophy" | "trophy2";
  name: string;
  platform: string;
  iconUrl: string | null;
  progress: number;
  hasTrophyGroups: boolean;
  lastUpdatedDateTime: string | null;
  playtimeMinutes: number | null;
  lastPlayedDateTime: string | null;
  defined: TrophyCounts;
  earned: TrophyCounts;
}

export interface MatchCandidate {
  id: string;
  title: string;
  platform: string;
}

function deriveNpServiceName(platformLabel: string): "trophy" | "trophy2" {
  return /ps5/i.test(platformLabel) ? "trophy2" : "trophy";
}

function readNpServiceName(t: any, platformLabel: string): "trophy" | "trophy2" {
  return t?.npServiceName === "trophy" || t?.npServiceName === "trophy2"
    ? t.npServiceName
    : deriveNpServiceName(platformLabel);
}

/**
 * Fetches PlayStation played-game stats (playtime + lastPlayedDateTime).
 * Best-effort: Sony restricts this for certain privacy tiers, so errors return
 * an empty map instead of failing trophy sync.
 */
export async function fetchPsnPlayedGamesMap(
  session: PsnSession
): Promise<Map<string, { playtimeMinutes: number | null; lastPlayedDateTime: string | null }>> {
  const map = new Map<string, { playtimeMinutes: number | null; lastPlayedDateTime: string | null }>();
  const api = await loadPsnApi();
  if (!api.getUserPlayedGames) return map;

  const auth = { accessToken: session.accessToken };
  const limit = 200;
  let offset = 0;

  try {
    for (let guard = 0; guard < 15; guard++) {
      await acquireRateSlot("psn");
      const page: any = await runWithTimeout(
        api.getUserPlayedGames(auth, session.accountId, { limit, offset }),
        20_000,
        "PSN played games"
      );
      const list: any[] = page?.titles ?? [];
      for (const item of list) {
        const key = normalizeTitleForMatch(item?.localizedName || item?.name || "");
        if (!key) continue;
        const mins = parseIsoDurationToMinutes(item?.playDuration);
        const lastPlayed = item?.lastPlayedDateTime ? String(item.lastPlayedDateTime) : null;
        const prev = map.get(key);
        if (!prev || (mins ?? 0) > (prev.playtimeMinutes ?? 0)) {
          map.set(key, {
            playtimeMinutes: mins ?? prev?.playtimeMinutes ?? null,
            lastPlayedDateTime: lastPlayed ?? prev?.lastPlayedDateTime ?? null,
          });
        }
      }
      const total = Number(page?.totalItemCount ?? 0);
      offset += limit;
      if (list.length < limit || (total > 0 && offset >= total)) break;
    }
  } catch {
    // Best-effort enrichment only.
  }

  return map;
}

export async function getOwnedPsnTitlesForUser(
  userId: string,
  opts: { includePlaytime?: boolean; session?: PsnSession } = {}
): Promise<{ titles: PsnTitleSummary[]; session: PsnSession }> {
  const session = opts.session ?? (await getPsnSession(userId));
  const api = await loadPsnApi();
  const auth = { accessToken: session.accessToken };

  const titles: PsnTitleSummary[] = [];
  const limit = 200;
  let offset = 0;

  for (let guard = 0; guard < 30; guard++) {
    await acquireRateSlot("psn");
    const page: any = await runWithTimeout(
      api.getUserTitles(auth, session.accountId, { limit, offset }),
      25_000,
      "PlayStation library scan"
    );
    const pageTitles: any[] = page?.trophyTitles ?? [];

    for (const t of pageTitles) {
      const name = String(t?.trophyTitleName ?? "").trim();
      const npCommunicationId = String(t?.npCommunicationId ?? "").trim();
      if (!name || !npCommunicationId) continue;

      const platform = String(t?.trophyTitlePlatform ?? "").trim();
      titles.push({
        npCommunicationId,
        npServiceName: readNpServiceName(t, platform),
        name,
        platform,
        iconUrl: t?.trophyTitleIconUrl ?? null,
        progress: Number(t?.progress ?? 0) || 0,
        hasTrophyGroups: !!t?.hasTrophyGroups,
        lastUpdatedDateTime: t?.lastUpdatedDateTime ? String(t.lastUpdatedDateTime) : null,
        playtimeMinutes: null,
        lastPlayedDateTime: t?.lastUpdatedDateTime ? String(t.lastUpdatedDateTime) : null,
        defined: {
          bronze: Number(t?.definedTrophies?.bronze ?? 0),
          silver: Number(t?.definedTrophies?.silver ?? 0),
          gold: Number(t?.definedTrophies?.gold ?? 0),
          platinum: Number(t?.definedTrophies?.platinum ?? 0),
        },
        earned: {
          bronze: Number(t?.earnedTrophies?.bronze ?? 0),
          silver: Number(t?.earnedTrophies?.silver ?? 0),
          gold: Number(t?.earnedTrophies?.gold ?? 0),
          platinum: Number(t?.earnedTrophies?.platinum ?? 0),
        },
      });
    }

    const total = Number(page?.totalItemCount ?? 0);
    offset += limit;
    if (pageTitles.length < limit || (total > 0 && offset >= total)) break;
  }

  if (opts.includePlaytime !== false && titles.length > 0) {
    const playedMap = await fetchPsnPlayedGamesMap(session);
    for (const t of titles) {
      const hit = playedMap.get(normalizeTitleForMatch(t.name));
      if (hit) {
        t.playtimeMinutes = hit.playtimeMinutes;
        if (hit.lastPlayedDateTime) {
          const hitTs = new Date(hit.lastPlayedDateTime).getTime();
          const curTs = t.lastPlayedDateTime ? new Date(t.lastPlayedDateTime).getTime() : 0;
          if (hitTs > curTs) t.lastPlayedDateTime = hit.lastPlayedDateTime;
        }
      }
    }
  }

  return { titles, session };
}

// --- Title Normalization & Fuzzy Matching -------------------------------

const EDITION_RE =
  /\b(?:digital\s+)?(?:standard|deluxe|collector'?s?|complete|definitive|ultimate|special|limited|launch|gold|premium|remastered|remaster|anniversary|director'?s?\s+cut|game of the year|goty|bundle|trophy\s+set)\b(?:\s+edition)?/gi;

const PLATFORM_TAG_RE =
  /\b(?:ps5|ps4|ps3|ps ?vita|vita|psp|playstation\s*[1-5]?|for playstation)\b/gi;

const ROMAN_MAP: Record<string, string> = {
  ii: "2",
  iii: "3",
  iv: "4",
  vi: "6",
  vii: "7",
  viii: "8",
  ix: "9",
  xi: "11",
  xii: "12",
  xiii: "13",
  xiv: "14",
  xv: "15",
  xvi: "16",
};

export function normalizeTitleForMatch(raw: string): string {
  return String(raw ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[™®©]/g, "")
    .replace(/\band\b/g, "&")
    .replace(EDITION_RE, " ")
    .replace(PLATFORM_TAG_RE, " ")
    .replace(/\s*[-–—:]\s*/g, " ")
    .replace(/[^a-z0-9& ]/g, " ")
    .replace(/\b(ii|iii|iv|vi|vii|viii|ix|xi|xii|xiii|xiv|xv|xvi)\b/g, (m) => ROMAN_MAP[m] ?? m)
    .replace(/\s{2,}/g, " ")
    .trim();
}

function looksLikePlayStation(platform: string): boolean {
  return /playstation|ps ?[1-5]|vita|psp/i.test(platform);
}

export function suggestGameId(
  psnName: string,
  _psnPlatform: string,
  games: MatchCandidate[]
): string | null {
  const target = normalizeTitleForMatch(psnName);
  if (!target) return null;

  const exact = games.filter((g) => normalizeTitleForMatch(g.title) === target);
  if (exact.length > 0) {
    return (exact.find((g) => looksLikePlayStation(g.platform)) ?? exact[0]).id;
  }

  const targetTokens = new Set(target.split(" ").filter((t) => t.length > 1));
  let best: { id: string; score: number } | null = null;

  for (const g of games) {
    const n = normalizeTitleForMatch(g.title);
    if (!n || n.length <= 3) continue;

    let score = 0;
    if (n.includes(target) || target.includes(n)) {
      const ratio = Math.min(n.length, target.length) / Math.max(n.length, target.length);
      score = 0.75 + ratio * 0.2;
    } else if (targetTokens.size >= 2) {
      const gTokens = new Set(n.split(" ").filter((t) => t.length > 1));
      let shared = 0;
      for (const tok of targetTokens) if (gTokens.has(tok)) shared++;
      const jaccard = shared / (targetTokens.size + gTokens.size - shared);
      if (jaccard >= 0.72) score = jaccard;
    }

    if (score > 0) {
      if (looksLikePlayStation(g.platform)) score += 0.08;
      if (!best || score > best.score) best = { id: g.id, score };
    }
  }

  return best ? best.id : null;
}

const PSN_PLATFORM_PREFERENCE: [RegExp, string][] = [
  [/ps5/i, "PlayStation 5"],
  [/ps4/i, "PlayStation 4"],
  [/ps3/i, "PlayStation 3"],
  [/vita/i, "PlayStation Vita"],
  [/psp/i, "PSP"],
];

export function mapPsnPlatformLabel(raw: string): string {
  for (const [re, label] of PSN_PLATFORM_PREFERENCE) {
    if (re.test(raw)) return label;
  }
  return "PlayStation 5";
}

// --- Full Trophy Sync (with pagination, group names & fallback) ---------

export interface TrophyRow {
  psnTrophyId: number;
  groupId: string;
  groupName: string | null;
  sortOrder: number;
  name: string;
  description: string | null;
  iconUrl: string | null;
  type: "bronze" | "silver" | "gold" | "platinum";
  hidden: boolean;
  rarityPct: number | null;
  rarityTier: number | null;
  earned: boolean;
  earnedAt: string | null;
}

function normalizeType(raw: unknown): TrophyRow["type"] {
  const t = String(raw ?? "").toLowerCase();
  return t === "bronze" || t === "silver" || t === "gold" || t === "platinum" ? t : "bronze";
}

async function fetchPaginatedTrophies(
  fn: (opts: { npServiceName: "trophy" | "trophy2"; limit: number; offset: number }) => Promise<any>,
  npServiceName: "trophy" | "trophy2"
): Promise<any[]> {
  const all: any[] = [];
  const limit = 800;
  let offset = 0;
  for (let guard = 0; guard < 10; guard++) {
    await acquireRateSlot("psn");
    const res = await runWithTimeout(fn({ npServiceName, limit, offset }), 25_000, "PSN trophy fetch");
    const items: any[] = res?.trophies ?? [];
    all.push(...items);
    const total = Number(res?.totalItemCount ?? 0);
    offset += limit;
    if (items.length < limit || (total > 0 && offset >= total)) break;
  }
  return all;
}

export async function syncTitleTrophiesWithSession(
  session: PsnSession,
  npCommunicationId: string,
  npServiceNameHint: "trophy" | "trophy2"
): Promise<{ rows: TrophyRow[]; resolvedServiceName: "trophy" | "trophy2" }> {
  const api = await loadPsnApi();
  const auth = { accessToken: session.accessToken };

  async function tryService(npServiceName: "trophy" | "trophy2"): Promise<TrophyRow[]> {
    const groupNames = new Map<string, string>();
    if (api.getTitleTrophyGroups) {
      try {
        await acquireRateSlot("psn");
        const groupsRes: any = await runWithTimeout(
          api.getTitleTrophyGroups(auth, npCommunicationId, { npServiceName }),
          15_000,
          "PSN trophy groups"
        );
        for (const g of (groupsRes?.trophyGroups ?? []) as any[]) {
          if (g?.trophyGroupId && g?.trophyGroupName) {
            groupNames.set(String(g.trophyGroupId), String(g.trophyGroupName));
          }
        }
      } catch {
        // Optional DLC group names.
      }
    }

    const [defs, earned] = await Promise.all([
      fetchPaginatedTrophies(
        (o) => api.getTitleTrophies(auth, npCommunicationId, "all", o),
        npServiceName
      ),
      fetchPaginatedTrophies(
        (o) => api.getUserTrophiesEarnedForTitle(auth, session.accountId, npCommunicationId, "all", o),
        npServiceName
      ),
    ]);

    const earnedByKey = new Map<string, any>();
    for (const e of earned) {
      const id = Number(e?.trophyId);
      const gid = String(e?.trophyGroupId ?? "default");
      if (Number.isInteger(id)) {
        earnedByKey.set(`${gid}:${id}`, e);
        if (!earnedByKey.has(`*:${id}`)) earnedByKey.set(`*:${id}`, e);
      }
    }

    return defs
      .map((d, i): TrophyRow | null => {
        const psnTrophyId = Number(d?.trophyId);
        if (!Number.isInteger(psnTrophyId)) return null;
        const groupId = String(d?.trophyGroupId ?? "default");
        const e = earnedByKey.get(`${groupId}:${psnTrophyId}`) ?? earnedByKey.get(`*:${psnTrophyId}`);
        const rateRaw = e?.trophyEarnedRate ?? d?.trophyEarnedRate;
        const rarityPct =
          typeof rateRaw === "string"
            ? parseFloat(rateRaw)
            : typeof rateRaw === "number"
            ? rateRaw
            : null;
        const rareRaw = e?.trophyRare ?? d?.trophyRare;
        const rarityTier = typeof rareRaw === "number" && Number.isInteger(rareRaw) ? rareRaw : null;

        return {
          psnTrophyId,
          groupId,
          groupName: groupNames.get(groupId) ?? (groupId === "default" ? "Base Game" : `DLC ${groupId}`),
          sortOrder: i,
          name: String(d?.trophyName ?? "Unknown trophy"),
          description: String(d?.trophyDetail ?? e?.trophyDetail ?? "").trim() || null,
          iconUrl: d?.trophyIconUrl ?? null,
          type: normalizeType(d?.trophyType),
          hidden: !!d?.trophyHidden,
          rarityPct: rarityPct !== null && Number.isFinite(rarityPct) ? rarityPct : null,
          rarityTier,
          earned: !!e?.earned,
          earnedAt: e?.earnedDateTime ?? null,
        };
      })
      .filter((t): t is TrophyRow => t !== null);
  }

  const other: "trophy" | "trophy2" = npServiceNameHint === "trophy" ? "trophy2" : "trophy";
  try {
    const rows = await tryService(npServiceNameHint);
    if (rows.length > 0) {
      return { rows, resolvedServiceName: npServiceNameHint };
    }
  } catch {
    // Fall through and try the alternate npServiceName (common for cross-gen titles).
  }

  const fallbackRows = await tryService(other);
  return { rows: fallbackRows, resolvedServiceName: other };
}

export interface ApplySyncResult {
  gameId: string;
  title: string;
  trophyCount: number;
  earnedCount: number;
  platinumEarned: boolean;
}

export async function applyTrophySyncForUser(opts: {
  userId: string;
  session?: PsnSession;
  gameId: string;
  npCommunicationId: string;
  npServiceName: "trophy" | "trophy2";
  titleName: string;
  psnLastUpdatedAt?: Date | null;
  playtimeMinutes?: number | null;
  lastPlayedAtHint?: Date | null;
}): Promise<ApplySyncResult> {
  const session = opts.session ?? (await getPsnSession(opts.userId));

  const [{ rows, resolvedServiceName }, game] = await Promise.all([
    syncTitleTrophiesWithSession(session, opts.npCommunicationId, opts.npServiceName),
    prisma.game.findUnique({
      where: { id: opts.gameId },
      select: { playStatus: true, playtimeMinutes: true, lastPlayedAt: true },
    }),
  ]);

  const platinumEarned = rows.some((r) => r.type === "platinum" && r.earned);
  const earnedCount = rows.filter((r) => r.earned).length;
  const progress = rows.length > 0 ? Math.round((earnedCount / rows.length) * 100) : 0;

  const earnedSummary: TrophyCounts = { bronze: 0, silver: 0, gold: 0, platinum: 0 };
  for (const r of rows) {
    if (r.earned) earnedSummary[r.type]++;
  }

  const earnedDates = rows
    .filter((r) => r.earned && r.earnedAt)
    .map((r) => new Date(r.earnedAt as string).getTime())
    .filter((t) => Number.isFinite(t));
  if (opts.lastPlayedAtHint) earnedDates.push(opts.lastPlayedAtHint.getTime());
  if (opts.psnLastUpdatedAt) earnedDates.push(opts.psnLastUpdatedAt.getTime());
  const lastPlayedAt = earnedDates.length > 0 ? new Date(Math.max(...earnedDates)) : game?.lastPlayedAt ?? null;

  let playStatus: string | undefined;
  if (platinumEarned) {
    playStatus = "platinum";
  } else if (game?.playStatus === "platinum") {
    playStatus = earnedCount > 0 ? "in_progress" : "unplayed";
  } else if (game?.playStatus === "unplayed" && earnedCount > 0) {
    playStatus = "in_progress";
  }

  await prisma.$transaction([
    prisma.trophy.deleteMany({ where: { gameId: opts.gameId } }),
    prisma.trophy.createMany({
      data: rows.map((r) => ({
        gameId: opts.gameId,
        psnTrophyId: r.psnTrophyId,
        groupId: r.groupId,
        groupName: r.groupName,
        sortOrder: r.sortOrder,
        name: r.name,
        description: r.description,
        iconUrl: r.iconUrl,
        type: r.type,
        hidden: r.hidden,
        rarityPct: r.rarityPct,
        rarityTier: r.rarityTier,
        earned: r.earned,
        earnedAt: r.earnedAt ? new Date(r.earnedAt) : null,
      })),
    }),
    prisma.game.update({
      where: { id: opts.gameId },
      data: {
        psnNpCommunicationId: opts.npCommunicationId,
        psnNpServiceName: resolvedServiceName,
        psnLastUpdatedAt: opts.psnLastUpdatedAt ?? lastPlayedAt,
        psnTrophyProgress: progress,
        psnEarnedSummary: earnedSummary as any,
        trophiesSyncedAt: new Date(),
        lastPlayedAt,
        ...(opts.playtimeMinutes != null ? { playtimeMinutes: opts.playtimeMinutes } : {}),
        ...(playStatus ? { playStatus } : {}),
      },
    }),
  ]);

  return {
    gameId: opts.gameId,
    title: opts.titleName,
    trophyCount: rows.length,
    earnedCount,
    platinumEarned,
  };
}

export async function unlinkTrophies(gameId: string): Promise<void> {
  await prisma.$transaction([
    prisma.trophy.deleteMany({ where: { gameId } }),
    prisma.game.update({
      where: { id: gameId },
      data: {
        psnNpCommunicationId: null,
        psnNpServiceName: null,
        psnLastUpdatedAt: null,
        psnTrophyProgress: null,
        psnEarnedSummary: null as any,
        trophiesSyncedAt: null,
      },
    }),
  ]);
}

export interface PsnTrophySummary {
  trophyLevel: number;
  progress: number;
  tier: number;
  bronze: number;
  silver: number;
  gold: number;
  platinum: number;
  total: number;
}

export async function fetchPsnTrophySummaryWithSession(
  session: PsnSession
): Promise<PsnTrophySummary> {
  const api = await loadPsnApi();
  if (!api.getUserTrophyProfileSummary) {
    throw new UpstreamError("psn-api does not expose getUserTrophyProfileSummary().");
  }
  await acquireRateSlot("psn");
  const r: any = await runWithTimeout(
    api.getUserTrophyProfileSummary({ accessToken: session.accessToken }, session.accountId),
    15_000,
    "PSN trophy summary"
  );
  const e = r?.earnedTrophies ?? {};
  const bronze = Number(e.bronze) || 0;
  const silver = Number(e.silver) || 0;
  const gold = Number(e.gold) || 0;
  const platinum = Number(e.platinum) || 0;

  return {
    trophyLevel: Number(r?.trophyLevel) || 0,
    progress: Number(r?.progress) || 0,
    tier: Number(r?.tier) || 0,
    bronze,
    silver,
    gold,
    platinum,
    total: bronze + silver + gold + platinum,
  };
}

export async function getPsnTrophySummaryForUser(userId: string): Promise<PsnTrophySummary> {
  const session = await getPsnSession(userId);
  return fetchPsnTrophySummaryWithSession(session);
}
