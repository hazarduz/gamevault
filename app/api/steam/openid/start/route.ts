import { NextRequest, NextResponse } from "next/server";
import { withApiHandler, requireUser } from "@/server/http";
import { buildSteamOpenIdUrl } from "@/server/services/steam";

export const dynamic = "force-dynamic";

function resolveOrigin(req: NextRequest): string {
  const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(/:$/, "") || "http";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  return `${proto}://${host}`;
}

export const GET = withApiHandler(async (req: NextRequest) => {
  await requireUser();
  const origin = resolveOrigin(req);
  const returnTo = `${origin}/api/steam/openid/callback`;
  const redirectUrl = buildSteamOpenIdUrl(returnTo, origin);
  return NextResponse.redirect(redirectUrl);
});
