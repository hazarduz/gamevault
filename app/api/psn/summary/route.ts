import { NextResponse } from "next/server";
import { withApiHandler, requireUser } from "@/server/http";
import { getPsnStats } from "@/lib/platform-stats";

export const dynamic = "force-dynamic";

export const POST = withApiHandler(async () => {
  const user = await requireUser();
  const stats = await getPsnStats(user.id, { force: true });
  return NextResponse.json(stats ?? { error: "PSN is not enabled or configured." });
});
