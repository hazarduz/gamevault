import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiHandler, requireUser, parseJsonBody } from "@/server/http";
import { startSyncJob } from "@/server/services/sync-engine";

export const dynamic = "force-dynamic";

const schema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
  force: z.boolean().optional(),
});

export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const { ids, force } = await parseJsonBody(req, schema);
  const job = await startSyncJob(user.id, {
    kind: "games",
    gameIds: ids,
    force: force ?? true,
  });
  return NextResponse.json({ job }, { status: 202 });
});
