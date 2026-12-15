// Shared sync logic for one signed-in user, factored out so it can run
// from more than one place: the home page's per-selection/per-page "sync"
// buttons (app/api/games/bulk-sync-achievements), the home page's single
// "Sync now" button (app/api/games/sync-now), and the unattended cron job
// (app/api/cron/sync-all) — which loops this across every account instead
// of just the signed-in one.
import { prisma } from "@/lib/prisma";
import { getUserPrefs } from "@/lib/prefs";
import { getSettings, getSteamApiKey } from "@/lib/settings";

const DEFAULT_BUDGET_MS = 45_000;
// How many games' worth of external API calls (Steam/PSN/RA) run at once.
// These syncs were fully sequential — one game's round-trips had to finish
// before the next one's started — which is most of why "Refresh this page"
// and "Sync now" felt slow on anything more than a handful of games. Each
// service tolerates this level of parallelism fine for one account's own
// key/token; this isn't hammering a shared resource.
const SYNC_CONCURRENCY = 6;

// Runs `worker` over `items` with at most `limit` in flight at once,
// stopping (without starting new work) once `shouldStop()` returns true —
// used to respect the time budget without overshooting it mid-batch.
async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  shouldStop: () => boolean,
  worker: (item: T) => Promise<void>
): Promise<number> {
  let index = 0;
  let processed = 0;
  async function lane() {
    while (index < items.length) {
      if (shouldStop()) return;
      const item = items[index++];
      processed++;
      await worker(item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return processed;
}

export interface SyncGamesResult {
  synced: number;
  skipped: number;
  remaining: number;
  errors: { title: string; message: string }[];
}

// Refreshes trophies/achievements for whichever of `gameIds` are already
// linked to PSN, Steam, and/or RetroAchievements. A game can be linked to
// more than one (e.g. a cross-linked console game), so each applicable
// integration is tried independently, same as the three separate sync
// buttons on a game's own page. Anything linked to none of the three is
// silently skipped, not an error. Time-budgeted: works through as many as
// it can and reports how many are left — `startedAt` lets a caller that's
// already spent part of its own budget (sync-now's new-games pull) hand
// over what's left instead of getting a fresh one.
export async function syncGamesAchievements(
  userId: string,
  gameIds: string[],
  opts: { budgetMs?: number; startedAt?: number } = {}
): Promise<SyncGamesResult> {
  const budgetMs = opts.budgetMs ?? DEFAULT_BUDGET_MS;
  const started = opts.startedAt ?? Date.now();

  const unique = Array.from(new Set(gameIds));
  if (unique.length === 0 || budgetMs <= 0) {
    return { synced: 0, skipped: 0, remaining: 0, errors: [] };
  }

  const games = await prisma.game.findMany({
    where: { id: { in: unique }, userId },
    select: {
      id: true,
      title: true,
      psnNpCommunicationId: true,
      psnNpServiceName: true,
      steamAchievementsAppId: true,
      steamAppId: true,
      raGameId: true,
    },
  });

  const linked = games.filter(
    (g) => g.psnNpCommunicationId || g.steamAchievementsAppId || g.steamAppId || g.raGameId
  );
  const skipped = games.length - linked.length;
  if (linked.length === 0) {
    return { synced: 0, skipped, remaining: 0, errors: [] };
  }

  const [prefs, steamApiKey] = await Promise.all([getUserPrefs(userId), getSteamApiKey()]);
  const psnCreds = {
    psnEnabled: prefs.psnEnabled,
    psnOnlineId: prefs.psnOnlineId,
    psnNpsso: prefs.psnNpsso,
  };
  const raCreds = { raEnabled: prefs.raEnabled, raUsername: prefs.raUsername, raApiKey: prefs.raApiKey };

  // Resolved once up front and reused — only if the set actually has a
  // Steam-linked game in it. Also pulls GetOwnedGames once for the whole
  // batch (not per game) so "Recently played" gets refreshed here too —
  // previously only "Sync now" did this (via pullNewlyPlayedGames below);
  // "Refresh this page" and the multi-select sync action went straight to
  // achievement/trophy syncing and never touched lastPlayedAt for Steam
  // games at all, which is why playtime since a game's last achievement
  // sync never showed up through those buttons.
  let steamId64: string | null = null;
  let steamIdError: string | null = null;
  let steamLastPlayed: Map<number, number> | null = null;
  if (linked.some((g) => g.steamAchievementsAppId || g.steamAppId)) {
    if (!steamApiKey || !prefs.steamId) {
      steamIdError = "No Steam Web API key or Steam ID set in Settings.";
    } else {
      try {
        const { resolveSteamId, getOwnedGames } = await import("@/lib/steam");
        steamId64 = await resolveSteamId(prefs.steamId, steamApiKey);
        const owned = await getOwnedGames(steamId64, steamApiKey);
        steamLastPlayed = new Map(
          owned.filter((g) => g.lastPlayed).map((g) => [g.appId, g.lastPlayed as number])
        );
      } catch (e: any) {
        steamIdError = e?.message || String(e);
      }
    }
  }

  const { applyTrophySync } = await import("@/lib/psn");
  const { applyAchievementSync } = await import("@/lib/steam-achievements");
  const { applyRaSync } = await import("@/lib/retroachievements");

  let synced = 0;
  const errors: { title: string; message: string }[] = [];

  const processed = await runWithConcurrency(
    linked,
    SYNC_CONCURRENCY,
    () => Date.now() - started > budgetMs,
    async (g) => {
      let anySucceeded = false;

      if (g.psnNpCommunicationId) {
        try {
          await applyTrophySync(
            psnCreds,
            g.id,
            g.psnNpCommunicationId,
            (g.psnNpServiceName as "trophy" | "trophy2" | null) ?? "trophy",
            g.title
          );
          anySucceeded = true;
        } catch (e: any) {
          errors.push({ title: g.title, message: `PSN: ${e?.message || e}` });
        }
      }

      if (g.steamAchievementsAppId || g.steamAppId) {
        if (steamId64 && steamApiKey) {
          try {
            await applyAchievementSync(
              g.id,
              (g.steamAchievementsAppId ?? g.steamAppId) as number,
              steamId64,
              steamApiKey
            );
            anySucceeded = true;
          } catch (e: any) {
            errors.push({ title: g.title, message: `Steam: ${e?.message || e}` });
          }
          if (g.steamAppId && steamLastPlayed?.has(g.steamAppId)) {
            await prisma.game
              .update({
                where: { id: g.id },
                data: { lastPlayedAt: new Date(steamLastPlayed.get(g.steamAppId)! * 1000) },
              })
              .catch(() => {});
          }
        } else {
          errors.push({ title: g.title, message: `Steam: ${steamIdError ?? "Not configured."}` });
        }
      }

      if (g.raGameId) {
        try {
          await applyRaSync(g.id, g.raGameId, raCreds);
          anySucceeded = true;
        } catch (e: any) {
          errors.push({ title: g.title, message: `RetroAchievements: ${e?.message || e}` });
        }
      }

      if (anySucceeded) synced++;
    }
  );

  return { synced, skipped, remaining: linked.length - processed, errors };
}

export interface PullNewGamesResult {
  steamAdded: number;
  psnAdded: number;
  errors: string[];
}

// Pulls in played-but-not-yet-imported Steam games and PSN titles with no
// existing-game suggestion, for one user — the unattended counterpart to
// Settings' manual "scan for games" buttons. Extracted from the cron job
// (app/api/cron/sync-all) so "Sync now" can run the exact same logic for
// just the signed-in user, on demand, instead of waiting for the schedule.
//
//  - Steam: owned games with playtime logged, not already imported. Safe
//    to run unattended — it only ever creates new rows, never touches an
//    existing one.
//  - PSN: titles with NO existing-game suggestion at all. A *fuzzy*
//    suggestion (lib/psn.ts's suggestGameId) is left for Settings' manual
//    review instead — auto-accepting a fuzzy match here could attach the
//    wrong game's trophies to an existing entry with nobody to catch it.
export async function pullNewlyPlayedGames(userId: string): Promise<PullNewGamesResult> {
  const result: PullNewGamesResult = { steamAdded: 0, psnAdded: 0, errors: [] };

  const [settings, steamApiKey, prefs] = await Promise.all([
    getSettings(),
    getSteamApiKey(),
    prisma.userPrefs.findUnique({ where: { userId } }),
  ]);

  const { searchIgdbGames } = await import("@/lib/igdb");
  const { normalizeTitleForMatch, getOwnedPsnTitles, suggestGameId, mapPsnPlatformLabel, applyTrophySync } =
    await import("@/lib/psn");
  const { resolveSteamId, getOwnedGames } = await import("@/lib/steam");

  function bestIgdbMatch(
    hits: { igdbId: number; title: string; coverUrl: string | null; releaseDate: string | null }[],
    name: string
  ) {
    return hits.find((h) => normalizeTitleForMatch(h.title) === normalizeTitleForMatch(name));
  }

  if (settings.steamImportEnabled && steamApiKey && prefs?.steamId) {
    try {
      const steamId64 = await resolveSteamId(prefs.steamId, steamApiKey);
      const owned = await getOwnedGames(steamId64, steamApiKey);
      const played = owned.filter((g) => g.playtimeMinutes > 0);

      const alreadyImported = new Set(
        (
          await prisma.game.findMany({
            where: { userId, steamAppId: { not: null } },
            select: { steamAppId: true },
          })
        ).map((g) => g.steamAppId as number)
      );
      const newOnes = played.filter((g) => !alreadyImported.has(g.appId));

      // Refresh the "Recently played" timestamp for games already
      // imported too, not just the new ones below — this fetch already
      // has fresh data for the whole library.
      await Promise.all(
        owned
          .filter((g) => alreadyImported.has(g.appId) && g.lastPlayed)
          .map((g) =>
            prisma.game.updateMany({
              where: { userId, steamAppId: g.appId },
              data: { lastPlayedAt: new Date(g.lastPlayed! * 1000) },
            })
          )
      );

      for (const g of newOnes) {
        try {
          const hits = await searchIgdbGames(g.name).catch(() => []);
          const match = bestIgdbMatch(hits, g.name);
          await prisma.game.create({
            data: {
              userId,
              title: match?.title ?? g.name,
              platform: "PC",
              format: "Digital",
              steamAppId: g.appId,
              igdbId: match?.igdbId ?? null,
              coverUrl: match?.coverUrl ?? null,
              releaseDate: match?.releaseDate ? new Date(match.releaseDate) : null,
              lastPlayedAt: g.lastPlayed ? new Date(g.lastPlayed * 1000) : null,
            },
          });
          result.steamAdded++;
        } catch (e: any) {
          result.errors.push(`Steam "${g.name}": ${e?.message || e}`);
        }
      }
    } catch (e: any) {
      result.errors.push(`Steam: ${e?.message || e}`);
    }
  }

  if (prefs?.psnEnabled && prefs.psnNpsso) {
    try {
      const creds = {
        psnEnabled: prefs.psnEnabled,
        psnOnlineId: prefs.psnOnlineId,
        psnNpsso: prefs.psnNpsso,
      };
      const [titles, candidates, alreadyLinkedRows] = await Promise.all([
        getOwnedPsnTitles(creds),
        prisma.game.findMany({
          where: { userId, psnNpCommunicationId: null },
          select: { id: true, title: true, platform: true },
        }),
        prisma.game.findMany({
          where: { userId, psnNpCommunicationId: { not: null } },
          select: { psnNpCommunicationId: true },
        }),
      ]);
      const alreadyLinked = new Set(alreadyLinkedRows.map((g) => g.psnNpCommunicationId as string));

      for (const t of titles) {
        if (alreadyLinked.has(t.npCommunicationId)) continue;
        if (suggestGameId(t.name, t.platform, candidates)) continue; // needs a human to confirm

        try {
          const platform = mapPsnPlatformLabel(t.platform);
          const hits = await searchIgdbGames(t.name).catch(() => []);
          const match = bestIgdbMatch(hits, t.name);
          const game = await prisma.game.create({
            data: {
              userId,
              title: match?.title ?? t.name,
              platform,
              format: "Physical",
              igdbId: match?.igdbId ?? null,
              coverUrl: match?.coverUrl ?? t.iconUrl ?? null,
              releaseDate: match?.releaseDate ? new Date(match.releaseDate) : null,
            },
          });
          await applyTrophySync(creds, game.id, t.npCommunicationId, t.npServiceName, t.name);
          result.psnAdded++;
        } catch (e: any) {
          result.errors.push(`PSN "${t.name}": ${e?.message || e}`);
        }
      }
    } catch (e: any) {
      result.errors.push(`PSN: ${e?.message || e}`);
    }
  }

  return result;
}
