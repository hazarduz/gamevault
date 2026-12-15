import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatForPlatform } from "@/lib/platforms";
import { withApiHandler, requireUser, parseJsonBody, ConflictError } from "@/server/http";

export const dynamic = "force-dynamic";

const createGameSchema = z.object({
  title: z.string().trim().min(1, "title is required"),
  platform: z.string().trim().min(1, "platform is required"),
  region: z.string().nullable().optional(),
  condition: z.string().nullable().optional(),
  format: z.enum(["Physical", "Digital"]).optional(),
  playStatus: z.string().optional(),
  notes: z.string().nullable().optional(),
  personalRating: z.number().int().min(1).max(10).nullable().optional(),
  playlist: z.boolean().optional(),
  igdbId: z.number().int().positive().nullable().optional(),
  coverUrl: z.string().nullable().optional(),
  releaseDate: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  genres: z.array(z.string()).optional(),
  developer: z.string().nullable().optional(),
  publisher: z.string().nullable().optional(),
  aggregatedRating: z.number().nullable().optional(),
});

export const GET = withApiHandler(async (req) => {
  const user = await requireUser();
  const q = req.nextUrl.searchParams.get("q")?.trim();

  const games = await prisma.game.findMany({
    where: {
      userId: user.id,
      wishlist: false,
      ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
    },
    orderBy: { title: "asc" },
  });

  // Never serialize raw cover bytes into collection listings.
  return NextResponse.json(games.map(({ coverImageData: _blob, ...rest }) => rest));
});

export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const body = await parseJsonBody(req, createGameSchema);

  const format = formatForPlatform(body.platform, body.format);
  const igdbId = body.igdbId ?? null;

  const data = {
    title: body.title,
    platform: body.platform,
    region: body.region ?? null,
    condition: format === "Digital" ? null : body.condition || null,
    format,
    playStatus: body.playStatus ?? "unplayed",
    notes: body.notes ?? null,
    personalRating: body.personalRating ?? null,
    playlist: body.playlist ?? false,
    igdbId,
    coverUrl: body.coverUrl ?? null,
    releaseDate: body.releaseDate ? new Date(body.releaseDate) : null,
    summary: body.summary ?? null,
    genres: body.genres ?? [],
    developer: body.developer ?? null,
    publisher: body.publisher ?? null,
    aggregatedRating: body.aggregatedRating ?? null,
  };

  const existing = igdbId
    ? await prisma.game.findFirst({ where: { userId: user.id, igdbId } })
    : null;

  if (existing) {
    if (!existing.wishlist) {
      throw new ConflictError("That game is already in your collection.");
    }
    const game = await prisma.game.update({
      where: { id: existing.id },
      data: { ...data, wishlist: false },
    });
    const { coverImageData: _blob, ...rest } = game;
    return NextResponse.json(rest);
  }

  const game = await prisma.game.create({ data: { ...data, userId: user.id } });
  const { coverImageData: _blob, ...rest } = game;
  return NextResponse.json(rest, { status: 201 });
});
