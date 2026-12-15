import { prisma } from "@/lib/prisma";
import { effectiveCoverUrl } from "@/lib/covers";
import { sortGames, DEFAULT_SORT, isSortValue, type SortValue } from "@/lib/sort-games";
import { isPlayStatus } from "@/lib/play-status";
import { DEFAULT_VIEW, isViewMode, type ViewMode } from "@/lib/view-mode";

export interface CollectionQuery {
  userId: string;
  q?: string;
  platform?: string;
  status?: string;
  media?: string;
  sort?: string;
  view?: string;
  page?: number;
  pageSize?: number;
}

export interface CollectionOverview {
  totalGames: number;
  completedGames: number;
  platinumGames: number;
  inProgressGames: number;
  totalValueGbp: number;
  totalPlaytimeMinutes: number;
  physicalGames: number;
  digitalGames: number;
}

export interface CollectionItem {
  id: string;
  title: string;
  platform: string;
  coverUrl: string | null;
  valueCibGbp: number | null;
  valueLooseGbp: number | null;
  score: number | null;
  playStatus: string;
  format: string;
  playtimeMinutes: number | null;
  playtime2WeeksMinutes: number | null;
  lastPlayedAt: string | null;
  trophies: { earned: number; total: number; source: "psn" | "steam" | "ra" } | null;
  hltbMainHours: number | null;
  hltbCompletionistHours: number | null;
}

export const COLLECTION_PAGE_SIZE = 48;

async function groupCounts(
  model: "trophy" | "achievement" | "retroAchievement",
  ids: string[]
): Promise<Record<string, { earned: number; total: number }>> {
  const out: Record<string, { earned: number; total: number }> = {};
  if (ids.length === 0) return out;
  const rows = await (prisma[model] as any).groupBy({
    by: ["gameId", "earned"],
    where: { gameId: { in: ids } },
    _count: { _all: true },
  });
  for (const r of rows as { gameId: string; earned: boolean; _count: { _all: number } }[]) {
    const c = out[r.gameId] ?? (out[r.gameId] = { earned: 0, total: 0 });
    c.total += r._count._all;
    if (r.earned) c.earned += r._count._all;
  }
  return out;
}

export async function queryUserCollection(input: CollectionQuery) {
  const q = input.q?.trim() || undefined;
  const platform = input.platform?.trim() || undefined;
  const status = isPlayStatus(input.status?.trim()) ? input.status!.trim() : undefined;
  const media =
    input.media === "Physical" || input.media === "Digital" ? input.media : undefined;
  const sort: SortValue = isSortValue(input.sort) ? input.sort : DEFAULT_SORT;
  const view: ViewMode = isViewMode(input.view) ? input.view : DEFAULT_VIEW;
  const pageSize = input.pageSize ?? COLLECTION_PAGE_SIZE;
  const filtered = !!(q || platform || status || media);

  const [matchingRows, platformRows] = await Promise.all([
    prisma.game.findMany({
      where: {
        userId: input.userId,
        wishlist: false,
        ...(platform ? { platform } : {}),
        ...(status ? { playStatus: status } : {}),
        ...(media ? { format: media } : {}),
        ...(q ? { title: { contains: q, mode: "insensitive" as const } } : {}),
      },
      select: {
        id: true,
        title: true,
        platform: true,
        format: true,
        playStatus: true,
        coverUrl: true,
        customCoverSet: true,
        coverImageUpdatedAt: true,
        valueCibGbp: true,
        valueLooseGbp: true,
        valueNewGbp: true,
        aggregatedRating: true,
        personalRating: true,
        dateAdded: true,
        releaseDate: true,
        lastPlayedAt: true,
        playtimeMinutes: true,
        playtime2WeeksMinutes: true,
        psnNpCommunicationId: true,
        steamAchievementsAppId: true,
        steamAppId: true,
        raGameId: true,
        hltbMainHours: true,
        hltbCompletionistHours: true,
      },
    }),
    prisma.game.findMany({
      where: { userId: input.userId, wishlist: false },
      select: { platform: true },
      distinct: ["platform"],
      orderBy: { platform: "asc" },
    }),
  ]);

  const sorted = sortGames(matchingRows as any[], sort) as typeof matchingRows;

  const overview: CollectionOverview = {
    totalGames: sorted.length,
    completedGames: 0,
    platinumGames: 0,
    inProgressGames: 0,
    totalValueGbp: 0,
    totalPlaytimeMinutes: 0,
    physicalGames: 0,
    digitalGames: 0,
  };

  for (const g of sorted) {
    if (g.playStatus === "completed") overview.completedGames++;
    else if (g.playStatus === "platinum") overview.platinumGames++;
    else if (g.playStatus === "in_progress") overview.inProgressGames++;

    if (g.format === "Digital") {
      overview.digitalGames++;
    } else {
      overview.physicalGames++;
      const v = g.valueCibGbp ?? g.valueLooseGbp;
      if (v) overview.totalValueGbp += Number(v);
    }

    if (g.playtimeMinutes && g.playtimeMinutes > 0) {
      overview.totalPlaytimeMinutes += g.playtimeMinutes;
    }
  }

  const totalCount = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const page = Math.min(Math.max(1, input.page ?? 1), totalPages);
  const pageGames = sorted.slice((page - 1) * pageSize, page * pageSize);

  const [trophyCounts, achievementCounts, raCounts] = await Promise.all([
    groupCounts(
      "trophy",
      pageGames.filter((g) => g.psnNpCommunicationId).map((g) => g.id)
    ),
    groupCounts(
      "achievement",
      pageGames.filter((g) => g.steamAchievementsAppId || g.steamAppId).map((g) => g.id)
    ),
    groupCounts(
      "retroAchievement",
      pageGames.filter((g) => g.raGameId).map((g) => g.id)
    ),
  ]);

  const items: CollectionItem[] = pageGames.map((g) => {
    const psn = trophyCounts[g.id];
    const steam = achievementCounts[g.id];
    const ra = raCounts[g.id];
    const trophies = psn
      ? { ...psn, source: "psn" as const }
      : steam
      ? { ...steam, source: "steam" as const }
      : ra
      ? { ...ra, source: "ra" as const }
      : null;

    return {
      id: g.id,
      title: g.title,
      platform: g.platform,
      coverUrl: effectiveCoverUrl(g),
      valueCibGbp: g.valueCibGbp ? Number(g.valueCibGbp) : null,
      valueLooseGbp: g.valueLooseGbp ? Number(g.valueLooseGbp) : null,
      score: g.aggregatedRating,
      playStatus: g.playStatus,
      format: g.format,
      playtimeMinutes: g.playtimeMinutes,
      playtime2WeeksMinutes: g.playtime2WeeksMinutes,
      lastPlayedAt: g.lastPlayedAt ? g.lastPlayedAt.toISOString() : null,
      trophies,
      hltbMainHours: g.hltbMainHours,
      hltbCompletionistHours: g.hltbCompletionistHours,
    };
  });

  return {
    items,
    platforms: platformRows.map((r) => r.platform),
    overview,
    pagination: { page, totalPages, totalCount, pageSize },
    filters: { q, platform, status, media, sort, view, filtered },
  };
}
