import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSettings, getSteamApiKey } from "@/lib/settings";

export const dynamic = "force-dynamic";

// POST /api/cron/sync-all — the unattended counterpart to Settings' manual
// "scan for games" buttons. Runs for every account, triggered by the cron
// job docker/entrypoint.sh installs (see its comment for why the secret
// check below exists instead of a normal session). Scope is deliberately
// narrow and conservative, since nobody's watching the result:
//
//  - Steam: owned games with playtime logged, not already imported. Safe
//    to add unattended — it only ever creates new rows, never touches an
//    existing one.
//  - PSN: titles with NO existing-game suggestion at all. A *fuzzy*
//    suggestion (lib/psn.ts's suggestGameId) is left for Settings' manual
//    review instead — auto-accepting a fuzzy match here could attach the
//    wrong game's trophies to an existing entry with nobody to catch it.
//
// Refreshing already-linked trophies/achievements is NOT done here; that's
// unchanged manual "sync" work in Settings. One account's failure never
// stops the rest from running.
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not set — scheduled sync is disabled." },
      { status: 500 }
    );
  }
  if (req.headers.get("x-cron-secret") !== secret) {
    return NextResponse.json({ error: "Not authorized." }, { status: 401 });
  }

  const [users, settings, steamApiKey] = await Promise.all([
    prisma.user.findMany({ select: { id: true, username: true } }),
    getSettings(),
    getSteamApiKey(),
  ]);

  const { searchIgdbGames } = await import("@/lib/igdb");
  const { normalizeTitleForMatch, getOwnedPsnTitles, suggestGameId, mapPsnPlatformLabel, applyTrophySync } =
    await import("@/lib/psn");
  const { resolveSteamId, getOwnedGames } = await import("@/lib/steam");

  function bestIgdbMatch(hits: { igdbId: number; title: string; coverUrl: string | null; releaseDate: string | null }[], name: string) {
    return hits.find((h) => normalizeTitleForMatch(h.title) === normalizeTitleForMatch(name));
  }

  const results: {
    username: string;
    steamAdded: number;
    psnAdded: number;
    errors: string[];
  }[] = [];

  for (const user of users) {
    const summary = { username: user.username, steamAdded: 0, psnAdded: 0, errors: [] as string[] };
    const prefs = await prisma.userPrefs.findUnique({ where: { userId: user.id } });

    if (settings.steamImportEnabled && steamApiKey && prefs?.steamId) {
      try {
        const steamId64 = await resolveSteamId(prefs.steamId, steamApiKey);
        const owned = await getOwnedGames(steamId64, steamApiKey);
        const played = owned.filter((g) => g.playtimeMinutes > 0);

        const alreadyImported = new Set(
          (
            await prisma.game.findMany({
              where: { userId: user.id, steamAppId: { not: null } },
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
                where: { userId: user.id, steamAppId: g.appId },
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
                userId: user.id,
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
            summary.steamAdded++;
          } catch (e: any) {
            summary.errors.push(`Steam "${g.name}": ${e?.message || e}`);
          }
        }
      } catch (e: any) {
        summary.errors.push(`Steam: ${e?.message || e}`);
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
            where: { userId: user.id, psnNpCommunicationId: null },
            select: { id: true, title: true, platform: true },
          }),
          prisma.game.findMany({
            where: { userId: user.id, psnNpCommunicationId: { not: null } },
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
                userId: user.id,
                title: match?.title ?? t.name,
                platform,
                format: "Physical",
                igdbId: match?.igdbId ?? null,
                coverUrl: match?.coverUrl ?? t.iconUrl ?? null,
                releaseDate: match?.releaseDate ? new Date(match.releaseDate) : null,
              },
            });
            await applyTrophySync(creds, game.id, t.npCommunicationId, t.npServiceName, t.name);
            summary.psnAdded++;
          } catch (e: any) {
            summary.errors.push(`PSN "${t.name}": ${e?.message || e}`);
          }
        }
      } catch (e: any) {
        summary.errors.push(`PSN: ${e?.message || e}`);
      }
    }

    if (summary.steamAdded || summary.psnAdded || summary.errors.length) {
      console.log(
        `[cron/sync-all] ${summary.username}: +${summary.steamAdded} Steam, +${summary.psnAdded} PSN` +
          (summary.errors.length ? `, ${summary.errors.length} error(s)` : "")
      );
      results.push(summary);
    }
  }

  return NextResponse.json({ users: users.length, results });
}
