import { NextResponse } from "next/server";
import { withApiHandler, requireUser } from "@/server/http";
import { testSteamConnection } from "@/server/services/steam";

export const dynamic = "force-dynamic";

export const POST = withApiHandler(async () => {
  const user = await requireUser();
  const diagnostic = await testSteamConnection(user.id);
  return NextResponse.json(diagnostic);
});
