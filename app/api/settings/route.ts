import { NextResponse } from "next/server";
import { z } from "zod";
import { getSettings, updateSettings } from "@/lib/settings";
import { clearIgdbTokenCache } from "@/lib/igdb";
import { isAdmin } from "@/lib/tenant";
import { withApiHandler, requireUser, requireAdmin, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const settingsPatchSchema = z.object({
  igdbEnabled: z.boolean().optional(),
  twitchClientId: z.string().optional(),
  twitchClientSecret: z.string().optional(),
  hltbEnabled: z.boolean().optional(),
  freeGamesEnabled: z.boolean().optional(),
  freeGamesTtlHours: z.number().min(1).max(168).optional(),
  steamImportEnabled: z.boolean().optional(),
  steamApiKey: z.string().optional(),
  steamGridDbApiKey: z.string().optional(),
  sharedPsnEnabled: z.boolean().optional(),
  sharedPsnNpsso: z.string().optional(),
  clearSharedPsnNpsso: z.boolean().optional(),
  updateRepo: z.string().optional(),
  autoCheckUpdates: z.boolean().optional(),
  updateGithubToken: z.string().optional(),
  priceChartingEnabled: z.boolean().optional(),
  currencyApiUrl: z.string().optional(),
});

function serialize(settings: Awaited<ReturnType<typeof getSettings>>, admin: boolean) {
  return {
    isAdmin: admin,
    igdbEnabled: settings.igdbEnabled,
    twitchClientId: settings.twitchClientId ?? "",
    hasTwitchClientIdFromEnv: !settings.twitchClientId && !!process.env.TWITCH_CLIENT_ID?.trim(),
    hasTwitchClientSecret: !!(
      settings.twitchClientSecret || process.env.TWITCH_CLIENT_SECRET?.trim()
    ),
    twitchClientSecretFromEnv:
      !settings.twitchClientSecret && !!process.env.TWITCH_CLIENT_SECRET?.trim(),
    hltbEnabled: settings.hltbEnabled,
    freeGamesEnabled: settings.freeGamesEnabled,
    freeGamesTtlHours: settings.freeGamesTtlHours,
    steamImportEnabled: settings.steamImportEnabled,
    hasSteamApiKey: !!(settings.steamApiKey || process.env.STEAM_API_KEY),
    hasSteamGridDbApiKey: !!(settings.steamGridDbApiKey || process.env.STEAMGRIDDB_API_KEY),
    sharedPsnEnabled: settings.sharedPsnEnabled,
    hasSharedPsnNpsso: !!settings.sharedPsnNpsso,
    sharedPsnLastError: admin ? settings.sharedPsnLastError ?? null : null,
    updateRepo: settings.updateRepo,
    autoCheckUpdates: settings.autoCheckUpdates,
    hasUpdateGithubToken: !!settings.updateGithubToken,
    priceChartingEnabled: settings.priceChartingEnabled,
    currencyApiUrl: settings.currencyApiUrl ?? "",
  };
}

export const GET = withApiHandler(async () => {
  const user = await requireUser();
  return NextResponse.json(serialize(await getSettings(), isAdmin(user)));
});

export const PATCH = withApiHandler(async (req) => {
  await requireAdmin();
  const body = await parseJsonBody(req, settingsPatchSchema);
  const data: Parameters<typeof updateSettings>[0] = {};

  if (body.igdbEnabled !== undefined) data.igdbEnabled = body.igdbEnabled;
  if (body.hltbEnabled !== undefined) data.hltbEnabled = body.hltbEnabled;
  if (body.freeGamesEnabled !== undefined) data.freeGamesEnabled = body.freeGamesEnabled;
  if (body.freeGamesTtlHours !== undefined) {
    data.freeGamesTtlHours = Math.min(168, Math.max(1, Math.round(body.freeGamesTtlHours)));
  }
  if (body.steamImportEnabled !== undefined) data.steamImportEnabled = body.steamImportEnabled;
  if (body.steamApiKey !== undefined && body.steamApiKey.trim() !== "") {
    data.steamApiKey = body.steamApiKey.trim();
  }
  if (body.steamGridDbApiKey !== undefined && body.steamGridDbApiKey.trim() !== "") {
    data.steamGridDbApiKey = body.steamGridDbApiKey.trim();
  }
  if (body.sharedPsnEnabled !== undefined) data.sharedPsnEnabled = body.sharedPsnEnabled;
  if (body.clearSharedPsnNpsso) {
    data.sharedPsnNpsso = null;
    data.sharedPsnAccessToken = null;
    data.sharedPsnAccessTokenExpiresAt = null;
    data.sharedPsnRefreshToken = null;
    data.sharedPsnRefreshTokenExpiresAt = null;
    data.sharedPsnLastError = null;
  } else if (body.sharedPsnNpsso !== undefined && body.sharedPsnNpsso.trim() !== "") {
    data.sharedPsnNpsso = body.sharedPsnNpsso.trim();
    data.sharedPsnAccessToken = null;
    data.sharedPsnAccessTokenExpiresAt = null;
    data.sharedPsnRefreshToken = null;
    data.sharedPsnRefreshTokenExpiresAt = null;
    data.sharedPsnLastError = null;
  }
  if (body.updateRepo !== undefined && body.updateRepo.trim()) {
    data.updateRepo = body.updateRepo.trim();
  }
  if (body.autoCheckUpdates !== undefined) data.autoCheckUpdates = body.autoCheckUpdates;
  if (body.updateGithubToken !== undefined && body.updateGithubToken.trim() !== "") {
    data.updateGithubToken = body.updateGithubToken.trim();
  }
  if (body.priceChartingEnabled !== undefined) data.priceChartingEnabled = body.priceChartingEnabled;
  let twitchChanged = false;
  if (body.twitchClientId !== undefined) {
    data.twitchClientId = body.twitchClientId.trim() || null;
    twitchChanged = true;
  }
  if (body.twitchClientSecret !== undefined && body.twitchClientSecret.trim() !== "") {
    data.twitchClientSecret = body.twitchClientSecret.trim();
    twitchChanged = true;
  }
  if (body.currencyApiUrl !== undefined) data.currencyApiUrl = body.currencyApiUrl.trim() || null;

  const updated = await updateSettings(data);
  if (twitchChanged) clearIgdbTokenCache();
  return NextResponse.json(serialize(updated, true));
});
