import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { getSteamGridDbApiKey } from "@/lib/settings";
import { getGridsBySteamAppId, searchGridsByTitle } from "@/lib/steamgriddb";
import { fetchAndStoreCoverFromUrl } from "@/lib/cover-storage";

export const dynamic = "force-dynamic";

const TIME_BUDGET_MS = 45_000;

// POST /api/games/bulk-steamgriddb { ids: string[] }
// Backs the home page's multi-select "Search SteamGridDB for art" action —
// the unattended counterpart to a game's own page, where you pick a
// specific result by hand. Here there's no one to ask per game, so it
// just takes the top match (SteamGridDB's own popularity-sorted order):
// exact art if the game is linked to a Steam app, otherwise the top title
// match's own top grid. A game with no match at all is skipped, not an
// error — most of a "select all" selection may not have one. Applies
// (and overwrites any existing custom cover) for every game in the
// selection, since being selected for this action is the signal — it
// doesn't try to guess which selected games "need" new art.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const apiKey = await getSteamGridDbApiKey();
  if (!apiKey) {
    return NextResponse.json(
      { error: "No SteamGridDB API key set by the admin — add one in Settings." },
      { status: 400 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Request body was not valid JSON" }, { status: 400 });
  }
  const ids: unknown = body?.ids;
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !id)) {
    return NextResponse.json(
      { error: "ids must be a non-empty array of game ids" },
      { status: 400 }
    );
  }
  const unique = Array.from(new Set(ids as string[]));
  if (unique.length === 0) {
    return NextResponse.json({ applied: 0, notFound: 0, remaining: 0, errors: [] });
  }

  const games = await prisma.game.findMany({
    where: { id: { in: unique }, userId: user.id },
    select: { id: true, title: true, steamAppId: true },
  });

  const started = Date.now();
  let applied = 0;
  let notFound = 0;
  let processed = 0;
  const errors: { title: string; message: string }[] = [];

  for (const g of games) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    processed++;
    try {
      let candidates = g.steamAppId
        ? await getGridsBySteamAppId(apiKey, g.steamAppId)
        : await searchGridsByTitle(apiKey, g.title, 1, 1);
      if (g.steamAppId && candidates.length === 0) {
        candidates = await searchGridsByTitle(apiKey, g.title, 1, 1);
      }
      const top = candidates[0];
      if (!top) {
        notFound++;
        continue;
      }
      await fetchAndStoreCoverFromUrl(g.id, top.url);
      applied++;
    } catch (e: any) {
      errors.push({ title: g.title, message: e?.message || String(e) });
    }
  }

  return NextResponse.json({ applied, notFound, remaining: games.length - processed, errors });
}
