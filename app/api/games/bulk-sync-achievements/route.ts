import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { syncGamesAchievements } from "@/lib/game-sync";

export const dynamic = "force-dynamic";

// POST /api/games/bulk-sync-achievements { ids: string[] }
// Backs the home page's multi-select "Sync achievements/trophies" action
// and the per-page "Refresh this page's achievements/trophies" button —
// see lib/game-sync.ts for the actual sync logic shared with "Sync now".
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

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

  const result = await syncGamesAchievements(user.id, ids as string[]);
  return NextResponse.json(result);
}
