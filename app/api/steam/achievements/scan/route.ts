import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { withApiHandler, requireUser, BadRequestError } from "@/server/http";
import { getSteamAppList, searchSteamAppList } from "@/server/services/steam";

export const dynamic = "force-dynamic";

export const POST = withApiHandler(async () => {
  const user = await requireUser();
  const settings = await getSettings();
  if (!settings.steamImportEnabled) {
    throw new BadRequestError("Steam integration is turned off in site settings.");
  }

  const [apps, unlinked, autoLinkable] = await Promise.all([
    getSteamAppList(),
    prisma.game.findMany({
      where: {
        userId: user.id,
        steamAchievementsAppId: null,
        steamAppId: null,
      },
      select: { id: true, title: true, platform: true },
      orderBy: { title: "asc" },
    }),
    prisma.game.count({
      where: {
        userId: user.id,
        steamAchievementsAppId: null,
        steamAppId: { not: null },
      },
    }),
  ]);

  const proposals = unlinked
    .map((g) => ({
      gameId: g.id,
      title: g.title,
      platform: g.platform,
      matches: searchSteamAppList(g.title, apps, 8),
    }))
    .filter((p) => p.matches.length > 0);

  return NextResponse.json({ proposals, autoLinkable });
});
