import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isDigitalOnlyPlatform } from "@/lib/platforms";
import { toHttpsSteamIcon } from "@/server/services/steam";
import {
  withApiHandler,
  requireUser,
  requireOwnedGame,
  parseJsonBody,
} from "@/server/http";

export const dynamic = "force-dynamic";

const patchGameSchema = z
  .object({
    title: z.string().trim().min(1).optional(),
    platform: z.string().trim().min(1).optional(),
    region: z.string().nullable().optional(),
    condition: z.string().nullable().optional(),
    format: z.enum(["Physical", "Digital"]).optional(),
    notes: z.string().nullable().optional(),
    personalRating: z.number().int().min(1).max(10).nullable().optional(),
    playStatus: z.string().optional(),
    wishlist: z.boolean().optional(),
    playlist: z.boolean().optional(),
    datePurchased: z.string().nullable().optional(),
    purchasePriceGbp: z.union([z.number(), z.string()]).nullable().optional(),
    playtimeMinutes: z.number().int().min(0).nullable().optional(),
    valueLooseGbp: z.union([z.number(), z.string()]).nullable().optional(),
    valueCibGbp: z.union([z.number(), z.string()]).nullable().optional(),
    valueNewGbp: z.union([z.number(), z.string()]).nullable().optional(),
    valueUpdatedAt: z.string().nullable().optional(),
    valueSource: z.string().nullable().optional(),
    igdbId: z.number().int().positive().nullable().optional(),
    coverUrl: z.string().nullable().optional(),
    releaseDate: z.string().nullable().optional(),
    summary: z.string().nullable().optional(),
    genres: z.array(z.string()).optional(),
    developer: z.string().nullable().optional(),
    publisher: z.string().nullable().optional(),
    aggregatedRating: z.number().nullable().optional(),
    metacriticScore: z.number().int().min(0).max(100).nullable().optional(),
    metacriticUrl: z.string().nullable().optional(),
    hltbMainHours: z.number().nullable().optional(),
    hltbMainExtraHours: z.number().nullable().optional(),
    hltbCompletionistHours: z.number().nullable().optional(),
    hltbUpdatedAt: z.string().nullable().optional(),
  })
  .passthrough();

export const GET = withApiHandler<{ params: { id: string } }>(async (_req, { params }) => {
  const user = await requireUser();
  const game = await requireOwnedGame(params.id, user.id);

  const [trophies, achievements, retroAchievements] = await Promise.all([
    game.psnNpCommunicationId
      ? prisma.trophy.findMany({
          where: { gameId: params.id },
          orderBy: [
            { earned: "desc" },
            { earnedAt: { sort: "desc", nulls: "last" } },
            { groupId: "asc" },
            { sortOrder: "asc" },
          ],
        })
      : [],
    game.steamAchievementsAppId || game.steamAppId
      ? prisma.achievement.findMany({
          where: { gameId: params.id },
          orderBy: [
            { earned: "desc" },
            { earnedAt: { sort: "desc", nulls: "last" } },
            { sortOrder: "asc" },
          ],
        })
      : [],
    game.raGameId
      ? prisma.retroAchievement.findMany({
          where: { gameId: params.id },
          orderBy: [
            { earned: "desc" },
            { earnedAt: { sort: "desc", nulls: "last" } },
            { sortOrder: "asc" },
          ],
        })
      : [],
  ]);

  const fixedAchievements = achievements.map((a) => ({
    ...a,
    iconUrl: toHttpsSteamIcon(a.iconUrl),
    iconGrayUrl: toHttpsSteamIcon(a.iconGrayUrl),
  }));

  const { coverImageData: _blob, ...gameWithoutBlob } = game;
  return NextResponse.json({
    ...gameWithoutBlob,
    trophies,
    achievements: fixedAchievements,
    retroAchievements,
  });
});

export const PATCH = withApiHandler<{ params: { id: string } }>(async (req, { params }) => {
  const user = await requireUser();
  const existing = await requireOwnedGame(params.id, user.id);
  const raw = await parseJsonBody(req, patchGameSchema);

  const data: Record<string, unknown> = { ...raw };
  // Never let client rewrite ownership, ids, or cover binary blobs.
  for (const forbidden of [
    "id",
    "userId",
    "createdAt",
    "updatedAt",
    "coverImageData",
    "coverImageType",
    "customCoverSet",
    "coverImageUpdatedAt",
    "trophies",
    "achievements",
    "retroAchievements",
  ]) {
    delete data[forbidden];
  }

  for (const f of ["releaseDate", "datePurchased", "valueUpdatedAt", "hltbUpdatedAt"]) {
    if (data[f]) data[f] = new Date(String(data[f]));
  }

  const effectivePlatform =
    typeof data.platform === "string" ? data.platform : existing.platform;
  if (isDigitalOnlyPlatform(effectivePlatform)) {
    data.format = "Digital";
    data.condition = null;
    data.valueLooseGbp = null;
    data.valueCibGbp = null;
    data.valueNewGbp = null;
    data.valueUpdatedAt = null;
    data.valueSource = null;
  }

  const updated = await prisma.game.update({
    where: { id: params.id },
    data: data as any,
  });
  const { coverImageData: _blob, ...gameWithoutBlob } = updated;
  return NextResponse.json(gameWithoutBlob);
});

export const DELETE = withApiHandler<{ params: { id: string } }>(async (_req, { params }) => {
  const user = await requireUser();
  await requireOwnedGame(params.id, user.id);
  await prisma.game.delete({ where: { id: params.id } });
  return NextResponse.json({ ok: true });
});
