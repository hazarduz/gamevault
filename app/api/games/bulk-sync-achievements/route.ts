import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { getUserPrefs } from "@/lib/prefs";
import { getSteamApiKey } from "@/lib/settings";

export const dynamic = "force-dynamic";

const TIME_BUDGET_MS = 45_000;

// POST /api/games/bulk-sync-achievements { ids: string[] }
// Refreshes trophies/achievements for whichever of the given games are
// already linked to PSN, Steam, and/or RetroAchievements — backs the
// home page's multi-select "Sync achievements/trophies" action. A game
// can be linked to more than one (e.g. a cross-linked console game), so
// each applicable integration is tried independently, same as the three
// separate sync buttons on a game's own page. Anything in the selection
// linked to none of the three is silently skipped, not an error — most
// of a large/"select all" selection won't be linked to anything. Time-
// budgeted like the per-platform sync-all routes: works through as many
// as it can in ~45s and reports how many are left.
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
  const unique = Array.from(new Set(ids as string[]));
  if (unique.length === 0) {
    return NextResponse.json({ synced: 0, skipped: 0, remaining: 0, errors: [] });
  }

  const games = await prisma.game.findMany({
    where: { id: { in: unique }, userId: user.id },
    select: {
      id: true,
      title: true,
      psnNpCommunicationId: true,
      psnNpServiceName: true,
      steamAchievementsAppId: true,
      steamAppId: true,
      raGameId: true,
    },
  });

  const linked = games.filter(
    (g) => g.psnNpCommunicationId || g.steamAchievementsAppId || g.steamAppId || g.raGameId
  );
  const skipped = games.length - linked.length;
  if (linked.length === 0) {
    return NextResponse.json({ synced: 0, skipped, remaining: 0, errors: [] });
  }

  const [prefs, steamApiKey] = await Promise.all([getUserPrefs(user.id), getSteamApiKey()]);
  const psnCreds = {
    psnEnabled: prefs.psnEnabled,
    psnOnlineId: prefs.psnOnlineId,
    psnNpsso: prefs.psnNpsso,
  };
  const raCreds = { raEnabled: prefs.raEnabled, raUsername: prefs.raUsername, raApiKey: prefs.raApiKey };

  // Resolved once up front and reused — same as the Steam sync-all route
  // — only if the selection actually has a Steam-linked game in it.
  let steamId64: string | null = null;
  let steamIdError: string | null = null;
  if (linked.some((g) => g.steamAchievementsAppId || g.steamAppId)) {
    if (!steamApiKey || !prefs.steamId) {
      steamIdError = "No Steam Web API key or Steam ID set in Settings.";
    } else {
      try {
        const { resolveSteamId } = await import("@/lib/steam");
        steamId64 = await resolveSteamId(prefs.steamId, steamApiKey);
      } catch (e: any) {
        steamIdError = e?.message || String(e);
      }
    }
  }

  const { applyTrophySync } = await import("@/lib/psn");
  const { applyAchievementSync } = await import("@/lib/steam-achievements");
  const { applyRaSync } = await import("@/lib/retroachievements");

  const started = Date.now();
  let synced = 0;
  let processed = 0;
  const errors: { title: string; message: string }[] = [];

  for (const g of linked) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    processed++;
    let anySucceeded = false;

    if (g.psnNpCommunicationId) {
      try {
        await applyTrophySync(
          psnCreds,
          g.id,
          g.psnNpCommunicationId,
          (g.psnNpServiceName as "trophy" | "trophy2" | null) ?? "trophy",
          g.title
        );
        anySucceeded = true;
      } catch (e: any) {
        errors.push({ title: g.title, message: `PSN: ${e?.message || e}` });
      }
    }

    if (g.steamAchievementsAppId || g.steamAppId) {
      if (steamId64 && steamApiKey) {
        try {
          await applyAchievementSync(
            g.id,
            (g.steamAchievementsAppId ?? g.steamAppId) as number,
            steamId64,
            steamApiKey
          );
          anySucceeded = true;
        } catch (e: any) {
          errors.push({ title: g.title, message: `Steam: ${e?.message || e}` });
        }
      } else {
        errors.push({ title: g.title, message: `Steam: ${steamIdError ?? "Not configured."}` });
      }
    }

    if (g.raGameId) {
      try {
        await applyRaSync(g.id, g.raGameId, raCreds);
        anySucceeded = true;
      } catch (e: any) {
        errors.push({ title: g.title, message: `RetroAchievements: ${e?.message || e}` });
      }
    }

    if (anySucceeded) synced++;
  }

  return NextResponse.json({
    synced,
    skipped,
    remaining: linked.length - processed,
    errors,
  });
}
