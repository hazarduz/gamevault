import { prisma } from "@/lib/prisma";

// There's always exactly one Settings row, id "singleton". This creates
// it on first access if it doesn't exist yet (fresh database).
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
  await getSettings(); // ensure row exists first
  return prisma.settings.update({
    where: { id: "singleton" },
    data,
  });
}

// Twitch/IGDB credentials can come from the database (set via the
// Settings page) or fall back to the .env file — DB takes priority so
// you can change them without redeploying.
export async function getTwitchCredentials() {
  const settings = await getSettings();
  return {
    clientId: settings.twitchClientId || process.env.TWITCH_CLIENT_ID || "",
    clientSecret:
      settings.twitchClientSecret || process.env.TWITCH_CLIENT_SECRET || "",
  };
}

// Steam Web API key — database first (set on the Settings page), then the
// STEAM_API_KEY env var, so it can be changed without redeploying.
export async function getSteamApiKey(): Promise<string> {
  const settings = await getSettings();
  return settings.steamApiKey || process.env.STEAM_API_KEY || "";
}

// SteamGridDB — same database-first-then-env-var pattern as the Steam Web
// API key above.
export async function getSteamGridDbApiKey(): Promise<string> {
  const settings = await getSettings();
  return settings.steamGridDbApiKey || process.env.STEAMGRIDDB_API_KEY || "";
}
