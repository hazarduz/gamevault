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

function cleanCredential(value: string | null | undefined): string {
  const trimmed = (value ?? "").trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export async function getTwitchCredentialsWithSource() {
  const settings = await getSettings();
  const dbId = cleanCredential(settings.twitchClientId);
  const envId = cleanCredential(process.env.TWITCH_CLIENT_ID);
  const dbSecret = cleanCredential(settings.twitchClientSecret);
  const envSecret = cleanCredential(process.env.TWITCH_CLIENT_SECRET);

  return {
    clientId: dbId || envId,
    clientSecret: dbSecret || envSecret,
    clientIdSource: (dbId ? "settings" : envId ? "env" : "none") as "settings" | "env" | "none",
    clientSecretSource: (dbSecret ? "settings" : envSecret ? "env" : "none") as
      | "settings"
      | "env"
      | "none",
  };
}

export async function getTwitchCredentials() {
  const { clientId, clientSecret } = await getTwitchCredentialsWithSource();
  return { clientId, clientSecret };
}

export async function getSteamApiKey(): Promise<string> {
  const settings = await getSettings();
  return settings.steamApiKey || process.env.STEAM_API_KEY || "";
}

export async function getSteamGridDbApiKey(): Promise<string> {
  const settings = await getSettings();
  return settings.steamGridDbApiKey || process.env.STEAMGRIDDB_API_KEY || "";
}
