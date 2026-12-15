import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withApiHandler, requireUser, NotFoundError } from "@/server/http";
import { cancelSyncJob, reconcileStaleJobs } from "@/server/services/sync-engine";

export const dynamic = "force-dynamic";

export const GET = withApiHandler<{ params: { id: string } }>(async (_req, { params }) => {
  const user = await requireUser();
  await reconcileStaleJobs(user.id);
  const job = await prisma.syncJob.findFirst({
    where: { id: params.id, userId: user.id },
  });
  if (!job) throw new NotFoundError("Sync job not found.");
  return NextResponse.json({ job });
});

export const DELETE = withApiHandler<{ params: { id: string } }>(async (_req, { params }) => {
  const user = await requireUser();
  const job = await cancelSyncJob(params.id, user.id);
  if (!job) throw new NotFoundError("Sync job not found.");
  return NextResponse.json({ job });
});
