import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatForPlatform } from "@/lib/platforms";
import { steamLibraryCoverUrl } from "@/server/services/steam";
import type { IgdbGameDetail } from "@/lib/igdb";
import { withApiHandler, requireUser, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const importSchema = z.object({
  games: z
    .array(
      z.object({
        igdbId: z.number().int().positive().nullable().optional(),
        title: z.string().trim().min(1),
        platform: z.string().trim().min(1),
        format: z.string().optional(),
        steamAppId: z.number().int().positive().nullable().optional(),
        playtimeMinutes: z.number().int().min(0).nullable().optional(),
        playtime2WeeksMinutes: z.number().int().min(0).nullable().optional(),
        lastPlayed: z.number().nullable().optional(),
      })
    )
    .min(1, "No games to import.")
    .max(1000),
});

export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const { games: list } = await parseJsonBody(req, importSchema);

  const existing = await prisma.game.findMany({
    where: { userId: user.id },
    select: { igdbId: true, steamAppId: true, title: true, platform: true },
  });
  const haveIgdb = new Set(existing.filter((e) => e.igdbId != null).map((e) => e.igdbId as number));
  const haveSteam = new Set(
    existing.filter((e) => e.steamAppId != null).map((e) => e.steamAppId as number)
  );
  const haveKey = new Set(
    existing.map((e) => `${e.title.toLowerCase()}|${e.platform.toLowerCase()}`)
  );

  const rows: {
    igdbId: number | null;
    steamAppId: number | null;
    title: string;
    platform: string;
    format: "Physical" | "Digital";
    playtimeMinutes: number | null;
    playtime2WeeksMinutes: number | null;
    lastPlayedAt: Date | null;
  }[] = [];
  let skipped = 0;

  for (const raw of list) {
    const igdbId = raw.igdbId ?? null;
    const steamAppId = raw.steamAppId ?? null;
    const lastPlayedAt =
      raw.lastPlayed && Number.isFinite(raw.lastPlayed) && raw.lastPlayed > 0
        ? new Date(raw.lastPlayed * 1000)
        : null;
    const format = formatForPlatform(raw.platform, raw.format);
    const key = `${raw.title.toLowerCase()}|${raw.platform.toLowerCase()}`;

    if (steamAppId != null && haveSteam.has(steamAppId)) {
      skipped++;
      continue;
    }
    if (igdbId != null) {
      if (haveIgdb.has(igdbId)) {
        skipped++;
        continue;
      }
      haveIgdb.add(igdbId);
    } else if (haveKey.has(key)) {
      skipped++;
      continue;
    }
    if (steamAppId != null) haveSteam.add(steamAppId);
    haveKey.add(key);

    rows.push({
      igdbId,
      steamAppId,
      title: raw.title,
      platform: raw.platform,
      format,
      playtimeMinutes: raw.playtimeMinutes ?? null,
      playtime2WeeksMinutes: raw.playtime2WeeksMinutes ?? null,
      lastPlayedAt,
    });
  }

  if (rows.length === 0) {
    return NextResponse.json({ imported: 0, skipped });
  }

  let details = new Map<number, IgdbGameDetail>();
  const idsToFetch = rows.map((r) => r.igdbId).filter((v): v is number => v != null);
  if (idsToFetch.length > 0) {
    try {
      const { getIgdbGameDetailsBatch } = await import("@/lib/igdb");
      details = await getIgdbGameDetailsBatch(idsToFetch);
    } catch {
      // Fall back cleanly to Steam CDN cover / bare title.
    }
  }

  const data = rows.map((r) => {
    const d = r.igdbId != null ? details.get(r.igdbId) : undefined;
    return {
      userId: user.id,
      title: d?.title ?? r.title,
      platform: r.platform,
      format: r.format,
      igdbId: r.igdbId,
      steamAppId: r.steamAppId,
      steamAchievementsAppId: r.steamAppId,
      playtimeMinutes: r.playtimeMinutes,
      playtime2WeeksMinutes: r.playtime2WeeksMinutes,
      lastPlayedAt: r.lastPlayedAt,
      playStatus: r.playtimeMinutes && r.playtimeMinutes > 0 ? "in_progress" : "unplayed",
      coverUrl: d?.coverUrl ?? (r.steamAppId ? steamLibraryCoverUrl(r.steamAppId) : null),
      releaseDate: d?.releaseDate ? new Date(d.releaseDate) : null,
      summary: d?.summary ?? null,
      genres: d?.genres ?? [],
      developer: d?.developer ?? null,
      publisher: d?.publisher ?? null,
      aggregatedRating: d?.aggregatedRating ?? null,
    };
  });

  let imported = 0;
  for (let i = 0; i < data.length; i += 200) {
    const res = await prisma.game.createMany({
      data: data.slice(i, i + 200) as any,
      skipDuplicates: true,
    });
    imported += res.count;
  }

  return NextResponse.json({ imported, skipped });
});
