import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserPrefs, updateUserPrefs } from "@/lib/prefs";
import { parseScoreBands, sanitizeScoreBands } from "@/lib/score-badge";
import { parseStatusColors, sanitizeStatusColors } from "@/lib/play-status";
import { withApiHandler, requireUser, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const prefsPatchSchema = z.object({
  theme: z.enum(["dark", "light", "system"]).optional(),
  scoreBadgeEnabled: z.boolean().optional(),
  scoreBadgeBands: z.array(z.any()).optional(),
  statusBadgeEnabled: z.boolean().optional(),
  dimCompleted: z.boolean().optional(),
  dimPlayedPreviously: z.boolean().optional(),
  dimStrength: z.number().min(20).max(95).optional(),
  statusColors: z.record(z.string(), z.string()).optional(),
  psnEnabled: z.boolean().optional(),
  psnOnlineId: z.string().optional(),
  psnNpsso: z.string().optional(),
  clearPsnNpsso: z.boolean().optional(),
  steamId: z.string().optional(),
  raEnabled: z.boolean().optional(),
  raUsername: z.string().optional(),
  raApiKey: z.string().optional(),
  exophaseUrl: z.string().optional(),
  psnProfilesUrl: z.string().optional(),
});

function serialize(p: Awaited<ReturnType<typeof getUserPrefs>>) {
  return {
    theme: p.theme || "dark",
    scoreBadgeEnabled: p.scoreBadgeEnabled,
    scoreBadgeBands: parseScoreBands(p.scoreBadgeBands),
    statusBadgeEnabled: p.statusBadgeEnabled,
    dimCompleted: p.dimCompleted,
    dimPlayedPreviously: p.dimPlayedPreviously,
    dimStrength: p.dimStrength,
    statusColors: parseStatusColors(p.statusColors),
    psnEnabled: p.psnEnabled,
    psnOnlineId: p.psnOnlineId ?? "",
    hasPsnNpsso: !!p.psnNpsso,
    psnAccountId: p.psnAccountId ?? null,
    psnAvatarUrl: p.psnAvatarUrl ?? null,
    psnLastConnectedAt: p.psnLastConnectedAt?.toISOString() ?? null,
    psnLastError: p.psnLastError ?? null,
    steamId: p.steamId ?? "",
    steamId64: p.steamId64 ?? null,
    steamPersonaName: p.steamPersonaName ?? null,
    steamAvatarUrl: p.steamAvatarUrl ?? null,
    steamProfileUrl: p.steamProfileUrl ?? null,
    steamLevel: p.steamLevel ?? null,
    steamVisibility: p.steamVisibility ?? null,
    steamLastConnectedAt: p.steamLastConnectedAt?.toISOString() ?? null,
    steamLastError: p.steamLastError ?? null,
    raEnabled: p.raEnabled,
    raUsername: p.raUsername ?? "",
    hasRaApiKey: !!p.raApiKey,
    exophaseUrl: p.exophaseUrl ?? "",
    psnProfilesUrl: p.psnProfilesUrl ?? "",
  };
}

export const GET = withApiHandler(async () => {
  const user = await requireUser();
  return NextResponse.json(serialize(await getUserPrefs(user.id)));
});

export const PATCH = withApiHandler(async (req) => {
  const user = await requireUser();
  const body = await parseJsonBody(req, prefsPatchSchema);
  const current = await getUserPrefs(user.id);
  const data: Parameters<typeof updateUserPrefs>[1] = {};

  if (body.theme !== undefined) data.theme = body.theme;
  if (body.scoreBadgeEnabled !== undefined) data.scoreBadgeEnabled = body.scoreBadgeEnabled;
  if (body.scoreBadgeBands !== undefined) {
    const clean = sanitizeScoreBands(body.scoreBadgeBands);
    data.scoreBadgeBands = clean.length > 0 ? JSON.stringify(clean) : null;
  }
  if (body.statusBadgeEnabled !== undefined) data.statusBadgeEnabled = body.statusBadgeEnabled;
  if (body.dimCompleted !== undefined) data.dimCompleted = body.dimCompleted;
  if (body.dimPlayedPreviously !== undefined) data.dimPlayedPreviously = body.dimPlayedPreviously;
  if (body.dimStrength !== undefined) {
    data.dimStrength = Math.min(95, Math.max(20, Math.round(body.dimStrength)));
  }
  if (body.statusColors !== undefined) {
    data.statusColors = JSON.stringify(sanitizeStatusColors(body.statusColors));
  }

  if (body.psnEnabled !== undefined) data.psnEnabled = body.psnEnabled;
  if (body.psnOnlineId !== undefined) {
    const nextOnlineId = body.psnOnlineId.trim() || null;
    data.psnOnlineId = nextOnlineId;
    if (nextOnlineId !== current.psnOnlineId) {
      data.psnAccountId = null;
      data.psnAvatarUrl = null;
      data.psnLastError = null;
    }
  }
  if (body.clearPsnNpsso) {
    data.psnNpsso = null;
    data.psnAccessToken = null;
    data.psnAccessTokenExpiresAt = null;
    data.psnRefreshToken = null;
    data.psnRefreshTokenExpiresAt = null;
    data.psnLastError = null;
  } else if (body.psnNpsso !== undefined && body.psnNpsso.trim() !== "") {
    data.psnNpsso = body.psnNpsso.trim();
    // Invalidate stale cached OAuth tokens so next call exchanges the fresh NPSSO cleanly.
    data.psnAccessToken = null;
    data.psnAccessTokenExpiresAt = null;
    data.psnRefreshToken = null;
    data.psnRefreshTokenExpiresAt = null;
    data.psnLastError = null;
  }

  if (body.steamId !== undefined) {
    const nextSteam = body.steamId.trim() || null;
    data.steamId = nextSteam;
    if (nextSteam !== current.steamId) {
      data.steamId64 = null;
      data.steamPersonaName = null;
      data.steamAvatarUrl = null;
      data.steamProfileUrl = null;
      data.steamLevel = null;
      data.steamVisibility = null;
      data.steamLastError = null;
    }
  }

  if (body.raEnabled !== undefined) data.raEnabled = body.raEnabled;
  if (body.raUsername !== undefined) data.raUsername = body.raUsername.trim() || null;
  if (body.raApiKey !== undefined && body.raApiKey.trim() !== "") {
    data.raApiKey = body.raApiKey.trim();
  }
  if (body.exophaseUrl !== undefined) data.exophaseUrl = body.exophaseUrl.trim() || null;
  if (body.psnProfilesUrl !== undefined) data.psnProfilesUrl = body.psnProfilesUrl.trim() || null;

  const updated = await updateUserPrefs(user.id, data);
  return NextResponse.json(serialize(updated));
});
