import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { getSteamGridDbApiKey } from "@/lib/settings";
import { getGridsBySteamAppId, searchGridsByTitle } from "@/lib/steamgriddb";

export const dynamic = "force-dynamic";

// GET /api/steamgriddb/search?appid=<steam appid>  — exact, one game's grids
// GET /api/steamgriddb/search?q=<title>            — fuzzy, top few matches
// Backs the "Search SteamGridDB for art" option alongside the custom-cover
// upload on a game's page.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const apiKey = await getSteamGridDbApiKey();
  if (!apiKey) {
    return NextResponse.json(
      { error: "No SteamGridDB API key set by the admin — add one in Settings." },
      { status: 400 }
    );
  }

  const appid = req.nextUrl.searchParams.get("appid");
  const q = req.nextUrl.searchParams.get("q")?.trim();

  try {
    if (appid) {
      const n = Number(appid);
      if (!Number.isInteger(n) || n <= 0) {
        return NextResponse.json({ error: "appid must be a positive integer" }, { status: 400 });
      }
      return NextResponse.json(await getGridsBySteamAppId(apiKey, n));
    }
    if (!q) return NextResponse.json({ error: "q or appid is required" }, { status: 400 });
    return NextResponse.json(await searchGridsByTitle(apiKey, q));
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 502 });
  }
}
