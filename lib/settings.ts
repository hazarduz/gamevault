import { prisma } from "@/lib/prisma";

export async function getSettings() {
  const existing = await prisma.settings.findUnique({
    where: { id: "singleton" },
  });
  if (existing) return existing;

  return prisma.settings.create({
    data: { id: "singleton" },
  });
}

export async function updateSettings(data: {
  igdbEnabled?: boolean;
  twitchClientId?: string | null;
  twitchClientSecret?: string | null;
  hltbEnabled?: boolean;
  freeGamesEnabled?: boolean;
  freeGamesTtlHours?: number;
  steamImportEnabled?: boolean;
  steamApiKey?: string | null;
  steamGridDbApiKey?: string | null;
  sharedPsnEnabled?: boolean;
  sharedPsnNpsso?: string | null;
  sharedPsnAccessToken?: string | null;
  sharedPsnAccessTokenExpiresAt?: Date | null;
  sharedPsnRefreshToken?: string | null;
  sharedPsnRefreshTokenExpiresAt?: Date | null;
  sharedPsnLastError?: string | null;
  updateRepo?: string;
  autoCheckUpdates?: boolean;
  updateGithubToken?: string | null;
  priceChartingEnabled?: boolean;
  currencyApiUrl?: string | null;
  scoreBadgeEnabled?: boolean;
  scoreBadgeBands?: string | null;
  statusBadgeEnabled?: boolean;
  statusColors?: string | null;
  dimCompleted?: boolean;
  psnEnabled?: boolean;
  psnOnlineId?: string | null;
  psnNpsso?: string | null;
}) {
  await getSettings();
  return prisma.settings.update({
    where: { id: "singleton" },
    data,
  });
}

export async function getTwitchCredentials() {
  const settings = await getSettings();
  return {
    clientId: settings.twitchClientId || process.env.TWITCH_CLIENT_ID || "",
    clientSecret: settings.twitchClientSecret || process.env.TWITCH_CLIENT_SECRET || "",
  };
}

export async function getSteamApiKey(): Promise<string> {
  const settings = await getSettings();
  return settings.steamApiKey || process.env.STEAM_API_KEY || "";
}

export async function getSteamGridDbApiKey(): Promise<string> {
  const settings = await getSettings();
  return settings.steamGridDbApiKey || process.env.STEAMGRIDDB_API_KEY || "";
}
