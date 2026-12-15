import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withApiHandler, requireUser } from "@/server/http";
import {
  getOwnedPsnTitlesForUser,
  suggestGameId,
  mapPsnPlatformLabel,
} from "@/server/services/psn";

export const dynamic = "force-dynamic";

export const POST = withApiHandler(async () => {
  const user = await requireUser();

  const [{ titles }, unlinkedGames, linkedRows] = await Promise.all([
    getOwnedPsnTitlesForUser(user.id, { includePlaytime: true }),
    prisma.game.findMany({
      where: { userId: user.id, psnNpCommunicationId: null },
      select: { id: true, title: true, platform: true },
      orderBy: { title: "asc" },
    }),
    prisma.game.findMany({
      where: { userId: user.id, psnNpCommunicationId: { not: null } },
      select: { psnNpCommunicationId: true },
    }),
  ]);

  const linkedIds = new Set(linkedRows.map((r) => r.psnNpCommunicationId as string));

  // Filter out PSN titles already linked to a game in this user's collection.
  const proposals = titles
    .filter((t) => !linkedIds.has(t.npCommunicationId))
    .map((t) => ({
      npCommunicationId: t.npCommunicationId,
      npServiceName: t.npServiceName,
      psnName: t.name,
      psnPlatform: t.platform,
      mappedPlatform: mapPsnPlatformLabel(t.platform),
      iconUrl: t.iconUrl,
      progress: t.progress,
      playtimeMinutes: t.playtimeMinutes,
      lastPlayedDateTime: t.lastPlayedDateTime,
      defined: t.defined,
      earned: t.earned,
      suggestedGameId: suggestGameId(t.name, t.platform, unlinkedGames),
    }));

  return NextResponse.json({
    proposals,
    games: unlinkedGames,
    linkedCount: linkedIds.size,
    totalPsnTitles: titles.length,
  });
});
