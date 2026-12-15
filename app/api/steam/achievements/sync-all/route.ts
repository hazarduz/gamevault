import { NextResponse } from "next/server";
import { withApiHandler, requireUser } from "@/server/http";
import { startSyncJob } from "@/server/services/sync-engine";

export const dynamic = "force-dynamic";

export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const body = await req.json().catch(() => ({}));
  const job = await startSyncJob(user.id, {
    kind: "steam",
    pullNewGames: Boolean(body?.pullNewGames),
    force: Boolean(body?.force),
  });
  return NextResponse.json({ job }, { status: 202 });
});
