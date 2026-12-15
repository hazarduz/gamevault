// Thin compatibility facade — the rewritten sync engine lives in server/services/sync-engine.ts.
import { prisma } from "@/lib/prisma";
import { executeSyncJob } from "@/server/services/sync-engine";

export {
  startSyncJob,
  executeSyncJob,
  cancelSyncJob,
  getActiveAndRecentJobs,
  reconcileStaleJobs,
  type SyncJobKind,
  type StartSyncOptions,
  type SyncJobError,
} from "@/server/services/sync-engine";

export async function runCronSyncForUser(userId: string) {
  const job = await prisma.syncJob.create({
    data: {
      userId,
      kind: "full",
      status: "queued",
      phase: "Scheduled sync starting…",
    },
  });
  await executeSyncJob(job.id, userId, { kind: "full", pullNewGames: true, force: false });
  return prisma.syncJob.findUnique({ where: { id: job.id } });
}
