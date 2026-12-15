import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { getUserPrefs } from "@/lib/prefs";
import { verifySteamOpenIdCallback, testSteamConnection } from "@/server/services/steam";

export const dynamic = "force-dynamic";

function resolveOrigin(req: NextRequest): string {
  const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(/:$/, "") || "http";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  return `${proto}://${host}`;
}

export async function GET(req: NextRequest) {
  const origin = resolveOrigin(req);
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.redirect(`${origin}/login?next=/settings?tab=steam`);
  }

  try {
    const steamId64 = await verifySteamOpenIdCallback(req.nextUrl.searchParams);
    await getUserPrefs(user.id);
    await prisma.userPrefs.update({
      where: { userId: user.id },
      data: {
        steamId: steamId64,
        steamId64,
        steamLastError: null,
      },
    });
    // Best-effort immediate profile & privacy check if Web API key is configured.
    await testSteamConnection(user.id).catch(() => {});
    return NextResponse.redirect(`${origin}/settings?tab=steam&steam=connected`);
  } catch (err: any) {
    const msg = encodeURIComponent(err?.message || "Steam linking failed.");
    return NextResponse.redirect(`${origin}/settings?tab=steam&steam_error=${msg}`);
  }
}
