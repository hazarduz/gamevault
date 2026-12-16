/**
 * Persistent background sync job engine.
 *
 * Replaces the old 45-second synchronous HTTP sync loops that timed out behind
 * reverse proxies and forced users to click "Sync" repeatedly.
 *
 * Capabilities:
 *  - Runs asynchronously in-process, persisting live progress to `SyncJob` rows.
 *  - Smart delta syncing (Exophase / Steam Hunters model):
 *      • PSN: pulls `getUserTitles` + `getUserPlayedGames` once, updates
 *        playtime/lastPlayedAt immediately, and only re-fetches full trophy
 *        lists for titles whose `lastUpdatedDateTime` or earned counts changed
 *        (or have never been synced), unless `force: true`.
 *      • Steam: pulls `GetOwnedGames` once, updates `playtimeMinutes`,
 *        `playtime2WeeksMinutes`, and `lastPlayedAt` across the library, and
 *        only re-fetches achievements for games that have never been synced or
 *        have new playtime / recent play activity, unless `force: true`.
 *  - Uses `NULLS FIRST` ordering so unsynced games are ALWAYS processed first.
 *  - Supports live cancellation via `cancelSyncJob(jobId, userId)`.
 *  - Rate-limited via `server/http.ts` so concurrent lanes never trip 429s.
 */

import { prisma } from "@/lib/prisma";
import { getUserPrefs } from "@/lib/prefs";
import { getSettings, getSteamApiKey } from "@/lib/settings";
import {
  getPsnSession,
  getOwnedPsnTitlesForUser,
  applyTrophySyncForUser,
  fetchPsnTrophySummaryWithSession,
  suggestGameId,
  mapPsnPlatformLabel,
  normalizeTitleForMatch,
  type PsnTitleSummary,
  type TrophyCounts,
} from "@/server/services/psn";
import {
  resolveSteamIdForUser,
  getOwnedGames,
  applyAchievementSync,
  steamLibraryCoverUrl,
  type SteamOwnedGame,
} from "@/server/services/steam";

export type SyncJobKind = "full" | "psn" | "steam" | "retroachievements" | "games";

export interface StartSyncOptions {
  kind: SyncJobKind;
  force?: boolean;
  pullNewGames?: boolean;
  gameIds?: string[];
}

export interface SyncJobError {
  title: string;
  source: "psn" | "steam" | "ra" | "system";
  message: string;
}

const SYNC_CONCURRENCY = 4;

const globalRunner = globalThis as unknown as {
  __gvActiveJobs?: Set<string>;
};
const activeJobs = globalRunner.__gvActiveJobs ?? new Set<string>();
globalRunner.__gvActiveJobs = activeJobs;

function bestIgdbMatch(
  hits: { igdbId: number; title: string; coverUrl: string | null; releaseDate: string | null }[],
  name: string
) {
  const norm = normalizeTitleForMatch(name);
  return hits.find((h) => normalizeTitleForMatch(h.title) === norm);
}

function psnCountsEqual(a: TrophyCounts | null | undefined, b: TrophyCounts): boolean {
  if (!a) return false;
  return (
    a.bronze === b.bronze &&
    a.silver === b.silver &&
    a.gold === b.gold &&
    a.platinum === b.platinum
  );
}

async function isCancelled(jobId: string): Promise<boolean> {
  const row = await prisma.syncJob.findUnique({
    where: { id: jobId },
    select: { cancelRequested: true },
  });
  return !!row?.cancelRequested;
}

async function runConcurrent<T>(
  items: T[],
  limit: number,
  shouldStop: () => Promise<boolean>,
  worker: (item: T) => Promise<void>
): Promise<void> {
  let index = 0;
  let stopped = false;

  async function lane() {
    while (index < items.length) {
      if (stopped) return;
      if (await shouldStop()) {
        stopped = true;
        return;
      }
      const item = items[index++];
      await worker(item);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, lane));
}

/**
 * Cleans up any jobs left in `running`/`queued` state after a server restart.
 */
export async function reconcileStaleJobs(userId?: string): Promise<void> {
  const staleBefore = new Date(Date.now() - 15 * 60 * 1000);
  const candidates = await prisma.syncJob.findMany({
    where: {
      ...(userId ? { userId } : {}),
      status: { in: ["queued", "running"] },
      updatedAt: { lt: staleBefore },
    },
    select: { id: true },
  });

  const orphanIds = candidates.map((c) => c.id).filter((id) => !activeJobs.has(id));
  if (orphanIds.length > 0) {
    await prisma.syncJob.updateMany({
      where: { id: { in: orphanIds } },
      data: {
        status: "failed",
        phase: "Interrupted by server restart",
        finishedAt: new Date(),
      },
    });
  }
}

export async function getActiveAndRecentJobs(userId: string, limit = 8) {
  await reconcileStaleJobs(userId);
  return prisma.syncJob.findMany({
    where: { userId },
    orderBy: { startedAt: "desc" },
    take: limit,
  });
}

export async function cancelSyncJob(jobId: string, userId: string) {
  const job = await prisma.syncJob.findFirst({
    where: { id: jobId, userId },
  });
  if (!job) return null;
  if (job.status !== "queued" && job.status !== "running") return job;

  return prisma.syncJob.update({
    where: { id: jobId },
    data: { cancelRequested: true, phase: "Cancelling…" },
  });
}

/**
 * Creates a persistent SyncJob and starts it asynchronously in the background.
 * If the user already has a running job of the same kind, returns that job.
 */
export async function startSyncJob(userId: string, opts: StartSyncOptions) {
  await reconcileStaleJobs(userId);

  const existing = await prisma.syncJob.findFirst({
    where: {
      userId,
      kind: opts.kind,
      status: { in: ["queued", "running"] },
    },
    orderBy: { startedAt: "desc" },
  });

  if (existing && activeJobs.has(existing.id)) {
    return existing;
  }

  const job = await prisma.syncJob.create({
    data: {
      userId,
      kind: opts.kind,
      status: "queued",
      phase: "Preparing sync…",
    },
  });

  activeJobs.add(job.id);
  void executeSyncJob(job.id, userId, opts).finally(() => {
    activeJobs.delete(job.id);
  });

  return job;
}

/**
 * Runs a sync job to completion (also callable synchronously by cron or legacy routes).
 */
export async function executeSyncJob(
  jobId: string,
  userId: string,
  opts: StartSyncOptions
) {
  const errors: SyncJobError[] = [];
  let total = 0;
  let completed = 0;
  let succeeded = 0;
  let skipped = 0;
  let added = 0;
  let failed = 0;
  let lastProgressFlush = 0;

  async function updateProgress(phase?: string, forceFlush = false) {
    const now = Date.now();
    if (!forceFlush && now - lastProgressFlush < 450) return;
    lastProgressFlush = now;
    await prisma.syncJob
      .update({
        where: { id: jobId },
        data: {
          status: "running",
          ...(phase ? { phase } : {}),
          total,
          completed,
          succeeded,
          skipped,
          added,
          failed,
          errors: errors.slice(-50) as any,
        },
      })
      .catch(() => {});
  }

  try {
    await updateProgress("Checking connected services…", true);

    const [prefs, settings, steamApiKey] = await Promise.all([
      getUserPrefs(userId),
      getSettings(),
      getSteamApiKey(),
    ]);

    const wantSteam =
      (opts.kind === "full" || opts.kind === "steam" || opts.kind === "games") &&
      settings.steamImportEnabled &&
      !!steamApiKey &&
      !!prefs.steamId;

    const wantPsn =
      (opts.kind === "full" || opts.kind === "psn" || opts.kind === "games") &&
      prefs.psnEnabled &&
      (!!prefs.psnNpsso || (settings.sharedPsnEnabled && !!settings.sharedPsnNpsso && !!prefs.psnOnlineId));

    const wantRa =
      (opts.kind === "full" || opts.kind === "retroachievements" || opts.kind === "games") &&
      prefs.raEnabled &&
      !!prefs.raUsername &&
      !!prefs.raApiKey;

    const pullNew = opts.pullNewGames ?? opts.kind === "full";
    const force = !!opts.force;

    // --- Phase 1: Prefetch Steam & PSN library snapshots once ------------

    let steamId64: string | null = null;
    let steamOwned: SteamOwnedGame[] = [];
    let steamByAppId = new Map<number, SteamOwnedGame>();

    if (wantSteam) {
      await updateProgress("Fetching Steam library & playtime…", true);
      try {
        steamId64 = await resolveSteamIdForUser(userId, steamApiKey);
        steamOwned = await getOwnedGames(steamId64, steamApiKey);
        steamByAppId = new Map(steamOwned.map((g) => [g.appId, g]));

        // Batch-update playtime + lastPlayedAt for all already-imported Steam games.
        const importedSteam = await prisma.game.findMany({
          where: { userId, steamAppId: { not: null } },
          select: { id: true, steamAppId: true },
        });
        const updates = importedSteam
          .map((row) => {
            const live = row.steamAppId ? steamByAppId.get(row.steamAppId) : undefined;
            if (!live) return null;
            return prisma.game.update({
              where: { id: row.id },
              data: {
                playtimeMinutes: live.playtimeMinutes,
                playtime2WeeksMinutes: live.playtime2WeeksMinutes,
                ...(live.lastPlayed ? { lastPlayedAt: new Date(live.lastPlayed * 1000) } : {}),
              },
            });
          })
          .filter((op): op is NonNullable<typeof op> => op !== null);

        for (let i = 0; i < updates.length; i += 50) {
          await prisma.$transaction(updates.slice(i, i + 50));
        }

        // Pull newly played Steam games if requested.
        if (pullNew && !(await isCancelled(jobId))) {
          const importedAppIds = new Set(importedSteam.map((g) => g.steamAppId as number));
          const newPlayed = steamOwned.filter(
            (g) => g.playtimeMinutes > 0 && !importedAppIds.has(g.appId)
          );
          if (newPlayed.length > 0) {
            await updateProgress(`Importing ${newPlayed.length} newly played Steam games…`, true);
            const { searchIgdbGames } = await import("@/lib/igdb");
            for (const g of newPlayed) {
              if (await isCancelled(jobId)) break;
              try {
                const hits = settings.igdbEnabled
                  ? await searchIgdbGames(g.name).catch(() => [])
                  : [];
                const match = bestIgdbMatch(hits, g.name);
                await prisma.game.create({
                  data: {
                    userId,
                    title: match?.title ?? g.name,
                    platform: "PC",
                    format: "Digital",
                    steamAppId: g.appId,
                    steamAchievementsAppId: g.appId,
                    igdbId: match?.igdbId ?? null,
                    coverUrl: match?.coverUrl ?? steamLibraryCoverUrl(g.appId),
                    releaseDate: match?.releaseDate ? new Date(match.releaseDate) : null,
                    lastPlayedAt: g.lastPlayed ? new Date(g.lastPlayed * 1000) : null,
                    playtimeMinutes: g.playtimeMinutes,
                    playtime2WeeksMinutes: g.playtime2WeeksMinutes,
                    playStatus: "in_progress",
                  },
                });
                added++;
              } catch (e: any) {
                errors.push({ title: g.name, source: "steam", message: e?.message || String(e) });
              }
            }
          }
        }
      } catch (e: any) {
        errors.push({ title: "Steam Library", source: "steam", message: e?.message || String(e) });
        await prisma.userPrefs
          .update({ where: { userId }, data: { steamLastError: e?.message || String(e) } })
          .catch(() => {});
      }
    }

    let psnSession: Awaited<ReturnType<typeof getPsnSession>> | null = null;
    let psnTitles: PsnTitleSummary[] = [];
    let psnByCommId = new Map<string, PsnTitleSummary>();

    if (wantPsn && !(await isCancelled(jobId))) {
      await updateProgress("Fetching PlayStation library & trophy summary…", true);
      try {
        const res = await getOwnedPsnTitlesForUser(userId, { includePlaytime: true });
        psnSession = res.session;
        psnTitles = res.titles;
        psnByCommId = new Map(psnTitles.map((t) => [t.npCommunicationId, t]));

        // Refresh cached account-wide PSN trophy summary right here while authenticated.
        fetchPsnTrophySummaryWithSession(psnSession)
          .then((summary) =>
            prisma.userPrefs.update({
              where: { userId },
              data: {
                psnTrophySummary: summary as any,
                psnTrophySummaryAt: new Date(),
                psnLastConnectedAt: new Date(),
                psnLastError: null,
              },
            })
          )
          .catch(() => {});

        // Pull newly launched PSN games with no ambiguous fuzzy match if requested.
        if (pullNew && !(await isCancelled(jobId))) {
          const [unlinkedCandidates, linkedRows] = await Promise.all([
            prisma.game.findMany({
              where: { userId, psnNpCommunicationId: null },
              select: { id: true, title: true, platform: true },
            }),
            prisma.game.findMany({
              where: { userId, psnNpCommunicationId: { not: null } },
              select: { psnNpCommunicationId: true },
            }),
          ]);
          const alreadyLinked = new Set(linkedRows.map((r) => r.psnNpCommunicationId as string));
          const brandNew = psnTitles.filter(
            (t) =>
              !alreadyLinked.has(t.npCommunicationId) &&
              !suggestGameId(t.name, t.platform, unlinkedCandidates)
          );

          if (brandNew.length > 0) {
            await updateProgress(`Importing ${brandNew.length} newly played PSN titles…`, true);
            const { searchIgdbGames } = await import("@/lib/igdb");
            for (const t of brandNew) {
              if (await isCancelled(jobId)) break;
              try {
                const platform = mapPsnPlatformLabel(t.platform);
                const hits = settings.igdbEnabled
                  ? await searchIgdbGames(t.name).catch(() => [])
                  : [];
                const match = bestIgdbMatch(hits, t.name);
                const created = await prisma.game.create({
                  data: {
                    userId,
                    title: match?.title ?? t.name,
                    platform,
                    format: "Physical",
                    igdbId: match?.igdbId ?? null,
                    coverUrl: match?.coverUrl ?? t.iconUrl ?? null,
                    releaseDate: match?.releaseDate ? new Date(match.releaseDate) : null,
                    psnNpCommunicationId: t.npCommunicationId,
                    psnNpServiceName: t.npServiceName,
                    playtimeMinutes: t.playtimeMinutes,
                    lastPlayedAt: t.lastPlayedDateTime ? new Date(t.lastPlayedDateTime) : null,
                  },
                });
                added++;
                // Trophies will be synced automatically in Phase 2 below since trophiesSyncedAt is null.
                void created;
              } catch (e: any) {
                errors.push({ title: t.name, source: "psn", message: e?.message || String(e) });
              }
            }
          }
        }
      } catch (e: any) {
        errors.push({ title: "PlayStation Network", source: "psn", message: e?.message || String(e) });
      }
    }

    if (await isCancelled(jobId)) {
      await prisma.syncJob.update({
        where: { id: jobId },
        data: { status: "cancelled", phase: "Cancelled", finishedAt: new Date() },
      });
      return;
    }

    // --- Phase 2: Build target game queue (NULLS FIRST!) -----------------

    const whereGame: any = { userId };
    if (opts.kind === "games" && opts.gameIds?.length) {
      whereGame.id = { in: Array.from(new Set(opts.gameIds)) };
    } else if (opts.kind === "psn") {
      whereGame.psnNpCommunicationId = { not: null };
    } else if (opts.kind === "steam") {
      whereGame.OR = [{ steamAchievementsAppId: { not: null } }, { steamAppId: { not: null } }];
    } else if (opts.kind === "retroachievements") {
      whereGame.raGameId = { not: null };
    } else {
      whereGame.OR = [
        { psnNpCommunicationId: { not: null } },
        { steamAchievementsAppId: { not: null } },
        { steamAppId: { not: null } },
        { raGameId: { not: null } },
      ];
    }

    const candidateGames = await prisma.game.findMany({
      where: whereGame,
      select: {
        id: true,
        title: true,
        psnNpCommunicationId: true,
        psnNpServiceName: true,
        psnLastUpdatedAt: true,
        psnEarnedSummary: true,
        trophiesSyncedAt: true,
        steamAppId: true,
        steamAchievementsAppId: true,
        steamAchievementsSyncedAt: true,
        steamLastSyncedPlaytime: true,
        playtimeMinutes: true,
        playtime2WeeksMinutes: true,
        lastPlayedAt: true,
        raGameId: true,
        raSyncedAt: true,
      },
      // CRITICAL FIX: NULLS FIRST so unsynced games are ALWAYS processed before older synced ones!
      orderBy: [
        { trophiesSyncedAt: { sort: "asc", nulls: "first" } },
        { steamAchievementsSyncedAt: { sort: "asc", nulls: "first" } },
        { raSyncedAt: { sort: "asc", nulls: "first" } },
      ],
    });

    total = candidateGames.length;
    await updateProgress(
      total > 0 ? `Syncing 0 of ${total} games…` : "Everything is already up to date.",
      true
    );

    const raCreds = {
      raEnabled: prefs.raEnabled,
      raUsername: prefs.raUsername,
      raApiKey: prefs.raApiKey,
    };
    const { applyRaSync } = wantRa ? await import("@/lib/retroachievements") : { applyRaSync: null };

    // Identify Steam games that still have hidden achievements missing descriptions
    // (e.g. synced before GetGameAchievements support) so delta sync backfills them.
    const candidateSteamGameIds = candidateGames
      .filter((g) => g.steamAchievementsAppId || g.steamAppId)
      .map((g) => g.id);
    const gamesMissingHiddenSteamDesc =
      wantSteam && !force && candidateSteamGameIds.length > 0
        ? new Set(
            (
              await prisma.achievement.findMany({
                where: {
                  gameId: { in: candidateSteamGameIds },
                  hidden: true,
                  OR: [{ description: null }, { description: "" }],
                },
                select: { gameId: true },
                distinct: ["gameId"],
              })
            ).map((r) => r.gameId)
          )
        : new Set<string>();

    await runConcurrent(
      candidateGames,
      SYNC_CONCURRENCY,
      () => isCancelled(jobId),
      async (g) => {
        let didSyncAny = false;
        let didSkipAny = false;
        let hadError = false;

        // 1. PlayStation Trophies (with delta check against getUserTitles!)
        if (
          g.psnNpCommunicationId &&
          (opts.kind === "full" || opts.kind === "psn" || opts.kind === "games")
        ) {
          if (!psnSession && wantPsn) {
            // Session already failed above; skip individual error spam.
          } else if (psnSession) {
            const liveTitle = psnByCommId.get(g.psnNpCommunicationId);
            const liveUpdatedMs = liveTitle?.lastUpdatedDateTime
              ? new Date(liveTitle.lastUpdatedDateTime).getTime()
              : null;
            const prevUpdatedMs = g.psnLastUpdatedAt ? g.psnLastUpdatedAt.getTime() : null;

            const unchanged =
              !force &&
              g.trophiesSyncedAt != null &&
              liveTitle != null &&
              psnCountsEqual(g.psnEarnedSummary as TrophyCounts | null, liveTitle.earned) &&
              (liveUpdatedMs == null || prevUpdatedMs == null || liveUpdatedMs <= prevUpdatedMs);

            if (unchanged) {
              // Still refresh playtime / lastPlayedAt if PSN played-games returned fresher values!
              if (
                liveTitle.playtimeMinutes != null &&
                liveTitle.playtimeMinutes !== g.playtimeMinutes
              ) {
                await prisma.game
                  .update({
                    where: { id: g.id },
                    data: {
                      playtimeMinutes: liveTitle.playtimeMinutes,
                      ...(liveTitle.lastPlayedDateTime
                        ? { lastPlayedAt: new Date(liveTitle.lastPlayedDateTime) }
                        : {}),
                    },
                  })
                  .catch(() => {});
              }
              didSkipAny = true;
            } else {
              try {
                await applyTrophySyncForUser({
                  userId,
                  session: psnSession,
                  gameId: g.id,
                  npCommunicationId: g.psnNpCommunicationId,
                  npServiceName:
                    (liveTitle?.npServiceName ??
                      (g.psnNpServiceName as "trophy" | "trophy2" | null)) ||
                    "trophy",
                  titleName: g.title,
                  psnLastUpdatedAt: liveTitle?.lastUpdatedDateTime
                    ? new Date(liveTitle.lastUpdatedDateTime)
                    : null,
                  playtimeMinutes: liveTitle?.playtimeMinutes ?? null,
                  lastPlayedAtHint: liveTitle?.lastPlayedDateTime
                    ? new Date(liveTitle.lastPlayedDateTime)
                    : null,
                });
                didSyncAny = true;
              } catch (e: any) {
                hadError = true;
                errors.push({ title: g.title, source: "psn", message: e?.message || String(e) });
              }
            }
          }
        }

        // 2. Steam Achievements (with playtime delta check!)
        const steamAppId = g.steamAchievementsAppId ?? g.steamAppId;
        if (
          steamAppId &&
          (opts.kind === "full" || opts.kind === "steam" || opts.kind === "games")
        ) {
          if (steamId64 && steamApiKey) {
            const live = g.steamAppId ? steamByAppId.get(g.steamAppId) : undefined;
            const livePlaytime = live?.playtimeMinutes ?? g.playtimeMinutes ?? 0;
            const liveLastPlayedMs = live?.lastPlayed ? live.lastPlayed * 1000 : null;
            const syncedAtMs = g.steamAchievementsSyncedAt?.getTime() ?? null;

            const unchanged =
              !force &&
              !gamesMissingHiddenSteamDesc.has(g.id) &&
              opts.kind !== "games" &&
              syncedAtMs != null &&
              live != null &&
              g.steamLastSyncedPlaytime != null &&
              livePlaytime <= g.steamLastSyncedPlaytime &&
              !live.playtime2WeeksMinutes &&
              (liveLastPlayedMs == null || liveLastPlayedMs <= syncedAtMs);

            if (unchanged) {
              didSkipAny = true;
            } else {
              try {
                await applyAchievementSync(g.id, steamAppId, steamId64, steamApiKey, {
                  playtimeMinutes: live?.playtimeMinutes ?? null,
                  playtime2WeeksMinutes: live?.playtime2WeeksMinutes ?? null,
                  lastPlayedAt: live?.lastPlayed ? new Date(live.lastPlayed * 1000) : null,
                });
                didSyncAny = true;
              } catch (e: any) {
                hadError = true;
                errors.push({ title: g.title, source: "steam", message: e?.message || String(e) });
              }
            }
          }
        }

        // 3. RetroAchievements
        if (
          g.raGameId &&
          applyRaSync &&
          (opts.kind === "full" || opts.kind === "retroachievements" || opts.kind === "games")
        ) {
          try {
            await applyRaSync(g.id, g.raGameId, raCreds);
            didSyncAny = true;
          } catch (e: any) {
            hadError = true;
            errors.push({ title: g.title, source: "ra", message: e?.message || String(e) });
          }
        }

        completed++;
        if (hadError && !didSyncAny) failed++;
        else if (didSyncAny) succeeded++;
        else if (didSkipAny) skipped++;
        else skipped++;

        await updateProgress(`Syncing ${completed} of ${total} games… (${g.title})`);
      }
    );

    const cancelled = await isCancelled(jobId);
    const finalPhase = cancelled
      ? `Cancelled after ${completed} of ${total} games`
      : `Done — ${succeeded} updated${added ? `, ${added} added` : ""}${
          skipped ? `, ${skipped} unchanged` : ""
        }${failed ? `, ${failed} failed` : ""}`;

    await prisma.syncJob.update({
      where: { id: jobId },
      data: {
        status: cancelled ? "cancelled" : "completed",
        phase: finalPhase,
        total,
        completed,
        succeeded,
        skipped,
        added,
        failed,
        errors: errors.slice(-50) as any,
        summary: {
          steamAdded: added,
          succeeded,
          skipped,
          failed,
          total,
        } as any,
        finishedAt: new Date(),
      },
    });
  } catch (err: any) {
    errors.push({
      title: "Sync Engine",
      source: "system",
      message: err?.message || String(err),
    });
    await prisma.syncJob
      .update({
        where: { id: jobId },
        data: {
          status: "failed",
          phase: err?.message || "Sync failed unexpectedly",
          total,
          completed,
          succeeded,
          skipped,
          added,
          failed: failed + 1,
          errors: errors.slice(-50) as any,
          finishedAt: new Date(),
        },
      })
      .catch(() => {});
  }
}
