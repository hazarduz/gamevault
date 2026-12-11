import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { pullNewlyPlayedGames } from "@/lib/game-sync";

export const dynamic = "force-dynamic";

// POST /api/cron/sync-all — the unattended counterpart to Settings' manual
// "scan for games" buttons (and the home page's "Sync now", its on-demand
// equivalent for one account). Runs for every account, triggered by the
// cron job docker/entrypoint.sh installs (see its comment for why the
// secret check below exists instead of a normal session). See
// lib/game-sync.ts's pullNewlyPlayedGames for what it actually does per
// account; one account's failure never stops the rest from running.
//
// Refreshing already-linked trophies/achievements is NOT done here; that's
// unchanged manual "sync" work in Settings, or "Sync now" on the home page.
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not set — scheduled sync is disabled." },
      { status: 500 }
    );
  }
  if (req.headers.get("x-cron-secret") !== secret) {
    return NextResponse.json({ error: "Not authorized." }, { status: 401 });
  }

  const users = await prisma.user.findMany({ select: { id: true, username: true } });

  const results: {
    username: string;
    steamAdded: number;
    psnAdded: number;
    errors: string[];
  }[] = [];

  for (const user of users) {
    const { steamAdded, psnAdded, errors } = await pullNewlyPlayedGames(user.id);
    if (steamAdded || psnAdded || errors.length) {
      console.log(
        `[cron/sync-all] ${user.username}: +${steamAdded} Steam, +${psnAdded} PSN` +
          (errors.length ? `, ${errors.length} error(s)` : "")
      );
      results.push({ username: user.username, steamAdded, psnAdded, errors });
    }
  }

  return NextResponse.json({ users: users.length, results });
}
