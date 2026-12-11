import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { pullNewlyPlayedGames, syncGamesAchievements } from "@/lib/game-sync";

export const dynamic = "force-dynamic";

const TOTAL_BUDGET_MS = 45_000;
const MIN_REFRESH_BUDGET_MS = 5_000; // guaranteed floor even if the new-games pull ran long

// POST /api/games/sync-now — the home page's "Sync now" button: on-demand
// equivalent of the unattended cron job (see lib/game-sync.ts), but for
// just the signed-in account and sharing one time budget across both
// halves — pull in newly-played Steam/PSN games, then spend whatever
// budget is left refreshing trophies/achievements across every game
// already linked to something. Time-budgeted like every other sync
// route here: click again to pick up where it left off.
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const started = Date.now();
  const added = await pullNewlyPlayedGames(user.id);

  const refreshBudget = Math.max(MIN_REFRESH_BUDGET_MS, TOTAL_BUDGET_MS - (Date.now() - started));
  const linkedIds = (
    await prisma.game.findMany({
      where: {
        userId: user.id,
        OR: [
          { psnNpCommunicationId: { not: null } },
          { steamAchievementsAppId: { not: null } },
          { steamAppId: { not: null } },
          { raGameId: { not: null } },
        ],
      },
      select: { id: true },
    })
  ).map((g) => g.id);

  const refreshed = await syncGamesAchievements(user.id, linkedIds, {
    budgetMs: refreshBudget,
    startedAt: Date.now(),
  });

  return NextResponse.json({
    steamAdded: added.steamAdded,
    psnAdded: added.psnAdded,
    addErrors: added.errors,
    achievementsSynced: refreshed.synced,
    achievementsRemaining: refreshed.remaining,
    achievementErrors: refreshed.errors,
  });
}
