import { NextResponse } from "next/server";
import { withApiHandler, requireUser } from "@/server/http";
import { startSyncJob } from "@/server/services/sync-engine";

export const dynamic = "force-dynamic";

// POST /api/games/sync-now — starts a non-blocking background full sync job
// (pulls newly played Steam & PSN games, updates playtimes, and delta-syncs
// PSN trophies, Steam achievements, and RetroAchievements).
export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const body = await req.json().catch(() => ({}));
  const force = Boolean(body?.force);
  const job = await startSyncJob(user.id, {
    kind: "full",
    pullNewGames: true,
    force,
  });
  return NextResponse.json({ job }, { status: 202 });
});
