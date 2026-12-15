import { NextResponse } from "next/server";
import { withApiHandler, requireUser } from "@/server/http";
import { testPsnConnection } from "@/server/services/psn";

export const dynamic = "force-dynamic";

export const POST = withApiHandler(async () => {
  const user = await requireUser();
  const diagnostic = await testPsnConnection(user.id);
  return NextResponse.json(diagnostic);
});
