import { NextResponse } from "next/server";
import { testIgdbConnection } from "@/lib/igdb";
import { withApiHandler, requireAdmin } from "@/server/http";

export const dynamic = "force-dynamic";

// POST /api/igdb/test
// Forces a fresh Twitch OAuth2 token exchange and runs a minimal IGDB query
// so admins can immediately diagnose credential or authorization issues.
export const POST = withApiHandler(async () => {
  await requireAdmin();
  const result = await testIgdbConnection();
  return NextResponse.json(result);
});
