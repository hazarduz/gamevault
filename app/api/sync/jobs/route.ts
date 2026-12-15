import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiHandler, requireUser, parseJsonBody } from "@/server/http";
import { startSyncJob, getActiveAndRecentJobs } from "@/server/services/sync-engine";

export const dynamic = "force-dynamic";

const startSchema = z.object({
  kind: z.enum(["full", "psn", "steam", "retroachievements", "games"]).default("full"),
  force: z.boolean().optional(),
  pullNewGames: z.boolean().optional(),
  gameIds: z.array(z.string().min(1)).max(500).optional(),
});

export const GET = withApiHandler(async () => {
  const user = await requireUser();
  const jobs = await getActiveAndRecentJobs(user.id, 10);
  return NextResponse.json({ jobs });
});

export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const input = await parseJsonBody(req, startSchema);
  const job = await startSyncJob(user.id, input);
  return NextResponse.json({ job }, { status: 202 });
});
