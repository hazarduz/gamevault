import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatForPlatform } from "@/lib/platforms";
import type { IgdbGameDetail } from "@/lib/igdb";
import { withApiHandler, requireUser, parseJsonBody } from "@/server/http";
import { getPsnSession, applyTrophySyncForUser } from "@/server/services/psn";

export const dynamic = "force-dynamic";

const importSchema = z.object({
  titles: z
    .array(
      z.object({
        npCommunicationId: z.string().min(1),
        npServiceName: z.enum(["trophy", "trophy2"]),
        psnName: z.string().optional(),
        platform: z.string().min(1),
        format: z.string().optional(),
        igdbId: z.number().int().positive().nullable().optional(),
        iconUrl: z.string().nullable().optional(),
        playtimeMinutes: z.number().int().min(0).nullable().optional(),
        lastPlayedDateTime: z.string().nullable().optional(),
      })
    )
    .min(1),
});

export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const { titles } = await parseJsonBody(req, importSchema);

  const alreadyLinked = new Set(
    (
      await prisma.game.findMany({
        where: { userId: user.id, psnNpCommunicationId: { not: null } },
        select: { psnNpCommunicationId: true },
      })
    ).map((g) => g.psnNpCommunicationId as string)
  );
  const rows = titles.filter((r) => !alreadyLinked.has(r.npCommunicationId));

  let details = new Map<number, IgdbGameDetail>();
  const idsToFetch = rows.map((r) => r.igdbId).filter((v): v is number => v != null);
  if (idsToFetch.length > 0) {
    try {
      const { getIgdbGameDetailsBatch } = await import("@/lib/igdb");
      details = await getIgdbGameDetailsBatch(idsToFetch);
    } catch {
      // Optional IGDB metadata enrichment.
    }
  }

  const session = await getPsnSession(user.id);

  let imported = 0;
  let platinums = 0;
  const errors: { psnName: string; message: string }[] = [];

  for (const row of rows) {
    const psnName = (row.psnName ?? "").trim() || "Untitled";
    try {
      const d = row.igdbId != null ? details.get(row.igdbId) : undefined;
      const game = await prisma.game.create({
        data: {
          userId: user.id,
          title: d?.title ?? psnName,
          platform: row.platform,
          format: formatForPlatform(row.platform, row.format ?? "Digital"),
          igdbId: row.igdbId ?? null,
          coverUrl: d?.coverUrl ?? row.iconUrl ?? null,
          releaseDate: d?.releaseDate ? new Date(d.releaseDate) : null,
          summary: d?.summary ?? null,
          genres: d?.genres ?? [],
          developer: d?.developer ?? null,
          publisher: d?.publisher ?? null,
          aggregatedRating: d?.aggregatedRating ?? null,
          playtimeMinutes: row.playtimeMinutes ?? null,
          lastPlayedAt: row.lastPlayedDateTime ? new Date(row.lastPlayedDateTime) : null,
        },
      });
      const result = await applyTrophySyncForUser({
        userId: user.id,
        session,
        gameId: game.id,
        npCommunicationId: row.npCommunicationId,
        npServiceName: row.npServiceName,
        titleName: psnName,
        playtimeMinutes: row.playtimeMinutes ?? null,
        lastPlayedAtHint: row.lastPlayedDateTime ? new Date(row.lastPlayedDateTime) : null,
      });
      imported++;
      if (result.platinumEarned) platinums++;
    } catch (e: any) {
      errors.push({ psnName, message: e?.message || String(e) });
    }
  }

  return NextResponse.json({ imported, platinums, remaining: 0, errors });
});
