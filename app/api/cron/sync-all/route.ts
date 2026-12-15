import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withApiHandler, requireCronSecret } from "@/server/http";
import { runCronSyncForUser } from "@/lib/game-sync";

export const dynamic = "force-dynamic";

export const POST = withApiHandler(async (req) => {
  requireCronSecret(req);
  const users = await prisma.user.findMany({ select: { id: true, username: true } });

  const results: {
    username: string;
    status: string;
    added: number;
    succeeded: number;
    skipped: number;
    failed: number;
  }[] = [];

  for (const user of users) {
    const job = await runCronSyncForUser(user.id);
    if (job) {
      results.push({
        username: user.username,
        status: job.status,
        added: job.added,
        succeeded: job.succeeded,
        skipped: job.skipped,
        failed: job.failed,
      });
      console.log(
        `[cron/sync-all] ${user.username}: ${job.status} (+${job.added} new, ${job.succeeded} synced, ${job.skipped} unchanged, ${job.failed} failed)`
      );
    }
  }

  return NextResponse.json({ users: users.length, results });
});
