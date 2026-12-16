import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { getSteamGridDbApiKey } from "@/lib/settings";
import {
  getGridsBySteamAppId,
  searchGridsByTitle,
  SteamGridDbError,
} from "@/lib/steamgriddb";

export const dynamic = "force-dynamic";

// GET /api/steamgriddb/search?appid=<steam appid>&q=<title> — tries exact Steam
// appid first and falls back to title search if SteamGridDB hasn't linked that
// appid yet; returns 200 [] when no art is found so reverse proxies never
// intercept a 502 with an HTML error page.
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
      const byAppId = await getGridsBySteamAppId(apiKey, n);
      if (byAppId.length > 0 || !q) {
        return NextResponse.json(byAppId);
      }
      return NextResponse.json(await searchGridsByTitle(apiKey, q));
    }
    if (!q) return NextResponse.json({ error: "q or appid is required" }, { status: 400 });
    return NextResponse.json(await searchGridsByTitle(apiKey, q));
  } catch (e: any) {
    const status = e instanceof SteamGridDbError ? e.status : 502;
    return NextResponse.json({ error: e?.message || String(e) }, { status });
  }
}
