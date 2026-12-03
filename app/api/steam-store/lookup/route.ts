import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { parseSteamAppId, getSteamStoreDetail } from "@/lib/steam-store";

export const dynamic = "force-dynamic";

// GET /api/steam-store/lookup?url=<Steam Store URL or bare appid>
// Backs the game detail page's "paste a Steam Store URL" fallback for
// when IGDB has no match (or the wrong one).
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const url = req.nextUrl.searchParams.get("url")?.trim();
  if (!url) return NextResponse.json({ error: "url is required" }, { status: 400 });

  const appId = parseSteamAppId(url);
  if (!appId) {
    return NextResponse.json(
      { error: "That doesn't look like a Steam Store URL (expected .../app/<id>/...)." },
      { status: 400 }
    );
  }

  try {
    const detail = await getSteamStoreDetail(appId);
    return NextResponse.json(detail);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 502 });
  }
}
