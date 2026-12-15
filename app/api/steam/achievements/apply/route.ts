import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSteamApiKey } from "@/lib/settings";
import { withApiHandler, requireUser, parseJsonBody, BadRequestError } from "@/server/http";
import { resolveSteamIdForUser, applyAchievementSync } from "@/server/services/steam";

export const dynamic = "force-dynamic";

const applySchema = z.object({
  links: z
    .array(
      z.object({
        gameId: z.string().min(1),
        appId: z.number().int().positive(),
      })
    )
    .min(1),
});

export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const { links } = await parseJsonBody(req, applySchema);

  const apiKey = await getSteamApiKey();
  if (!apiKey) throw new BadRequestError("No Steam Web API key configured by the admin.");
  const steamId64 = await resolveSteamIdForUser(user.id, apiKey);

  const owned = new Set(
    (
      await prisma.game.findMany({
        where: { userId: user.id, id: { in: links.map((l) => l.gameId) } },
        select: { id: true },
      })
    ).map((g) => g.id)
  );

  let linked = 0;
  const errors: { gameId: string; message: string }[] = [];

  for (const l of links) {
    if (!owned.has(l.gameId)) {
      errors.push({ gameId: l.gameId, message: "Game not in your collection." });
      continue;
    }
    try {
      await applyAchievementSync(l.gameId, l.appId, steamId64, apiKey);
      linked++;
    } catch (e: any) {
      errors.push({ gameId: l.gameId, message: e?.message || String(e) });
    }
  }

  return NextResponse.json({ linked, errors });
});
