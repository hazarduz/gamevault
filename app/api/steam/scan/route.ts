import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getUserPrefs } from "@/lib/prefs";
import { getSettings, getSteamApiKey } from "@/lib/settings";
import { withApiHandler, requireUser, BadRequestError } from "@/server/http";
import {
  resolveSteamIdForUser,
  getOwnedGames,
  steamLibraryCoverUrl,
} from "@/server/services/steam";

export const dynamic = "force-dynamic";

export const POST = withApiHandler(async () => {
  const user = await requireUser();
  const [prefs, settings, apiKey] = await Promise.all([
    getUserPrefs(user.id),
    getSettings(),
    getSteamApiKey(),
  ]);

  if (!settings.steamImportEnabled) {
    throw new BadRequestError("Steam import is disabled in Site Administration.");
  }
  if (!apiKey) {
    throw new BadRequestError("No Steam Web API key set — the site admin adds it in Settings.");
  }
  if (!prefs.steamId) {
    throw new BadRequestError("No Steam account linked — sign in with Steam or enter your Steam ID first.");
  }

  const steamId64 = await resolveSteamIdForUser(user.id, apiKey);
  const owned = await getOwnedGames(steamId64, apiKey);

  const importedRows = await prisma.game.findMany({
    where: { userId: user.id, steamAppId: { not: null } },
    select: { id: true, steamAppId: true },
  });
  const importedByAppId = new Map<number, string>(
    importedRows.map((g) => [g.steamAppId as number, g.id])
  );

  // Batch refresh playtime & lastPlayedAt for all already-imported Steam games.
  const updates = owned
    .filter((g) => importedByAppId.has(g.appId))
    .map((g) =>
      prisma.game.update({
        where: { id: importedByAppId.get(g.appId)! },
        data: {
          playtimeMinutes: g.playtimeMinutes,
          playtime2WeeksMinutes: g.playtime2WeeksMinutes,
          ...(g.lastPlayed ? { lastPlayedAt: new Date(g.lastPlayed * 1000) } : {}),
        },
      })
    );
  for (let i = 0; i < updates.length; i += 50) {
    await prisma.$transaction(updates.slice(i, i + 50));
  }

  const games = owned
    .filter((g) => !importedByAppId.has(g.appId))
    .map((g) => ({
      steamAppId: g.appId,
      name: g.name,
      playtimeMinutes: g.playtimeMinutes,
      playtime2WeeksMinutes: g.playtime2WeeksMinutes,
      lastPlayed: g.lastPlayed,
      steamCoverUrl: steamLibraryCoverUrl(g.appId),
    }));

  return NextResponse.json({
    games,
    total: owned.length,
    skipped: owned.length - games.length,
  });
});
