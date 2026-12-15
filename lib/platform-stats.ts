import { prisma } from "@/lib/prisma";
import { isDigitalOnlyPlatform } from "@/lib/platforms";
import { getUserPrefs } from "@/lib/prefs";
import { getSettings } from "@/lib/settings";
import { getPsnTrophySummaryForUser, type PsnTrophySummary } from "@/server/services/psn";

export const PSN_STATS_PLATFORMS = ["PlayStation 4", "PlayStation 5", "PlayStation 3", "PlayStation Vita"];

export function platformStatsKind(platform: string | undefined): "psn" | "steam" | null {
  if (!platform) return null;
  if (PSN_STATS_PLATFORMS.includes(platform)) return "psn";
  if (isDigitalOnlyPlatform(platform)) return "steam";
  return null;
}

const PSN_TTL_MS = 6 * 60 * 60 * 1000;

export interface PsnStats extends PsnTrophySummary {
  fetchedAt: string | null;
  stale: boolean;
}

export async function getPsnStats(
  userId: string,
  opts: { force?: boolean } = {}
): Promise<PsnStats | null> {
  const [prefs, settings] = await Promise.all([getUserPrefs(userId), getSettings()]);
  const hasPsnCreds =
    prefs.psnEnabled &&
    (!!prefs.psnNpsso || (settings.sharedPsnEnabled && !!settings.sharedPsnNpsso && !!prefs.psnOnlineId));
  if (!hasPsnCreds) return null;

  const cached = prefs.psnTrophySummary as PsnTrophySummary | null;
  const cachedAt = prefs.psnTrophySummaryAt;
  const fresh =
    !opts.force &&
    cached &&
    cachedAt &&
    Date.now() - new Date(cachedAt).getTime() < PSN_TTL_MS;

  if (fresh) {
    return { ...(cached as PsnTrophySummary), fetchedAt: cachedAt!.toISOString(), stale: false };
  }

  try {
    const summary = await getPsnTrophySummaryForUser(userId);
    const now = new Date();
    await prisma.userPrefs.update({
      where: { userId },
      data: { psnTrophySummary: summary as any, psnTrophySummaryAt: now },
    });
    return { ...summary, fetchedAt: now.toISOString(), stale: false };
  } catch {
    if (cached) {
      return {
        ...(cached as PsnTrophySummary),
        fetchedAt: cachedAt ? cachedAt.toISOString() : null,
        stale: true,
      };
    }
    return null;
  }
}

export interface SteamStats {
  unlocked: number;
  available: number;
  perfectGames: number;
  gamesTracked: number;
  pcGames: number;
  totalPlaytimeHours: number;
}

export async function getSteamStats(userId: string): Promise<SteamStats> {
  const games = await prisma.game.findMany({
    where: { userId, wishlist: false },
    select: { id: true, platform: true, playtimeMinutes: true },
  });
  const pcGames = games.filter((g) => isDigitalOnlyPlatform(g.platform));
  const pcIds = pcGames.map((g) => g.id);
  const totalPlaytimeHours = Math.round(
    pcGames.reduce((sum, g) => sum + (g.playtimeMinutes ?? 0), 0) / 60
  );

  const empty: SteamStats = {
    unlocked: 0,
    available: 0,
    perfectGames: 0,
    gamesTracked: 0,
    pcGames: pcIds.length,
    totalPlaytimeHours,
  };
  if (pcIds.length === 0) return empty;

  const rows = await prisma.achievement.groupBy({
    by: ["gameId", "earned"],
    where: { gameId: { in: pcIds } },
    _count: { _all: true },
  });

  const perGame = new Map<string, { earned: number; total: number }>();
  for (const r of rows as { gameId: string; earned: boolean; _count: { _all: number } }[]) {
    const g = perGame.get(r.gameId) ?? { earned: 0, total: 0 };
    g.total += r._count._all;
    if (r.earned) g.earned += r._count._all;
    perGame.set(r.gameId, g);
  }

  let unlocked = 0;
  let available = 0;
  let perfectGames = 0;
  for (const g of perGame.values()) {
    unlocked += g.earned;
    available += g.total;
    if (g.total > 0 && g.earned === g.total) perfectGames++;
  }

  return {
    unlocked,
    available,
    perfectGames,
    gamesTracked: perGame.size,
    pcGames: pcIds.length,
    totalPlaytimeHours,
  };
}
