import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withApiHandler, requireUser, parseJsonBody } from "@/server/http";
import { getPsnSession, applyTrophySyncForUser } from "@/server/services/psn";

export const dynamic = "force-dynamic";

const applySchema = z.object({
  links: z
    .array(
      z.object({
        npCommunicationId: z.string().min(1),
        npServiceName: z.enum(["trophy", "trophy2"]),
        psnName: z.string().optional(),
        gameId: z.string().min(1),
        playtimeMinutes: z.number().int().min(0).nullable().optional(),
        lastPlayedDateTime: z.string().nullable().optional(),
      })
    )
    .min(1),
});

export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const { links } = await parseJsonBody(req, applySchema);

  const owned = new Set(
    (
      await prisma.game.findMany({
        where: { userId: user.id, id: { in: links.map((l) => l.gameId) } },
        select: { id: true },
      })
    ).map((g) => g.id)
  );

  const session = await getPsnSession(user.id);

  let linked = 0;
  let platinums = 0;
  const errors: { psnName: string; message: string }[] = [];

  for (const link of links) {
    const titleName = (link.psnName ?? "").trim() || "Untitled";
    if (!owned.has(link.gameId)) {
      errors.push({ psnName: titleName, message: "That game isn't in your collection." });
      continue;
    }
    try {
      const result = await applyTrophySyncForUser({
        userId: user.id,
        session,
        gameId: link.gameId,
        npCommunicationId: link.npCommunicationId,
        npServiceName: link.npServiceName,
        titleName,
        playtimeMinutes: link.playtimeMinutes ?? null,
        lastPlayedAtHint: link.lastPlayedDateTime ? new Date(link.lastPlayedDateTime) : null,
      });
      linked++;
      if (result.platinumEarned) platinums++;
    } catch (e: any) {
      errors.push({ psnName: titleName, message: e?.message || String(e) });
    }
  }

  return NextResponse.json({ linked, platinums, errors });
});
