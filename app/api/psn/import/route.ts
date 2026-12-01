import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { getUserPrefs } from "@/lib/prefs";
import { formatForPlatform } from "@/lib/platforms";
import type { IgdbGameDetail } from "@/lib/igdb";

export const dynamic = "force-dynamic";

const TIME_BUDGET_MS = 45_000;

interface ImportRow {
  npCommunicationId: string;
  npServiceName: "trophy" | "trophy2";
  psnName: string;
  platform: string;
  format: "Physical" | "Digital";
  igdbId: number | null;
}

// POST /api/psn/import { titles: [{ npCommunicationId, npServiceName,
// psnName, platform, format, igdbId? }] }
// Creates a brand-new collection entry for each PSN title that isn't
// already linked to one, then immediately pulls its full trophy list —
// unlike /api/psn/apply (which only links a title to a game that already
// exists), this is "I played this on PSN and don't have it in my
// collection yet at all". Every title PSN's own API returns here has, by
// definition, actually been launched (that's when Sony allocates its
// trophy set), so there's no separate "only if played" filter needed —
// see /api/psn/scan's comment.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Request body was not valid JSON" }, { status: 400 });
  }

  const titles: unknown = body?.titles;
  if (!Array.isArray(titles) || titles.length === 0) {
    return NextResponse.json({ error: "titles must be a non-empty array" }, { status: 400 });
  }

  const clean: ImportRow[] = [];
  for (const t of titles as any[]) {
    if (
      typeof t?.npCommunicationId === "string" &&
      t.npCommunicationId &&
      (t?.npServiceName === "trophy" || t?.npServiceName === "trophy2") &&
      typeof t?.platform === "string" &&
      t.platform
    ) {
      const n = Number(t?.igdbId);
      clean.push({
        npCommunicationId: t.npCommunicationId,
        npServiceName: t.npServiceName,
        psnName: String(t?.psnName ?? "").trim() || "Untitled",
        platform: t.platform,
        format: formatForPlatform(t.platform, t?.format),
        igdbId: Number.isInteger(n) && n > 0 ? n : null,
      });
    }
  }
  if (clean.length === 0) {
    return NextResponse.json({ error: "No valid titles to import." }, { status: 400 });
  }

  const prefs = await getUserPrefs(user.id);
  const creds = {
    psnEnabled: prefs.psnEnabled,
    psnOnlineId: prefs.psnOnlineId,
    psnNpsso: prefs.psnNpsso,
  };

  // Never add the same PSN title twice, even across repeated imports.
  const alreadyLinked = new Set(
    (
      await prisma.game.findMany({
        where: { userId: user.id, psnNpCommunicationId: { not: null } },
        select: { psnNpCommunicationId: true },
      })
    ).map((g) => g.psnNpCommunicationId as string)
  );
  const rows = clean.filter((r) => !alreadyLinked.has(r.npCommunicationId));

  let details = new Map<number, IgdbGameDetail>();
  const idsToFetch = rows.map((r) => r.igdbId).filter((v): v is number => v != null);
  if (idsToFetch.length > 0) {
    try {
      const { getIgdbGameDetailsBatch } = await import("@/lib/igdb");
      details = await getIgdbGameDetailsBatch(idsToFetch);
    } catch {
      // IGDB unavailable — fall back to the bare PSN title/platform below.
    }
  }

  const { applyTrophySync } = await import("@/lib/psn");

  const started = Date.now();
  let imported = 0;
  let platinums = 0;
  let remaining = rows.length;
  const errors: { psnName: string; message: string }[] = [];

  for (const row of rows) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    remaining--;
    try {
      const d = row.igdbId != null ? details.get(row.igdbId) : undefined;
      const game = await prisma.game.create({
        data: {
          userId: user.id,
          title: d?.title ?? row.psnName,
          platform: row.platform,
          format: row.format,
          igdbId: row.igdbId,
          coverUrl: d?.coverUrl ?? null,
          releaseDate: d?.releaseDate ? new Date(d.releaseDate) : null,
          summary: d?.summary ?? null,
          genres: d?.genres ?? [],
          developer: d?.developer ?? null,
          publisher: d?.publisher ?? null,
          aggregatedRating: d?.aggregatedRating ?? null,
        },
      });
      const result = await applyTrophySync(
        creds,
        game.id,
        row.npCommunicationId,
        row.npServiceName,
        row.psnName
      );
      imported++;
      if (result.platinumEarned) platinums++;
    } catch (e: any) {
      errors.push({ psnName: row.psnName, message: e?.message || String(e) });
    }
  }

  return NextResponse.json({ imported, platinums, remaining, errors });
}
