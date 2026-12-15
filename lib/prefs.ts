import { prisma } from "@/lib/prisma";

export async function getUserPrefs(userId: string) {
  const existing = await prisma.userPrefs.findUnique({ where: { userId } });
  if (existing) return existing;
  return prisma.userPrefs.create({ data: { userId } });
}

export async function updateUserPrefs(
  userId: string,
  data: {
    theme?: string;
    scoreBadgeEnabled?: boolean;
    scoreBadgeBands?: string | null;
    statusBadgeEnabled?: boolean;
    statusColors?: string | null;
    dimCompleted?: boolean;
    dimPlayedPreviously?: boolean;
    dimStrength?: number;
    psnEnabled?: boolean;
    psnOnlineId?: string | null;
    psnNpsso?: string | null;
    psnAccountId?: string | null;
    psnAccessToken?: string | null;
    psnAccessTokenExpiresAt?: Date | null;
    psnRefreshToken?: string | null;
    psnRefreshTokenExpiresAt?: Date | null;
    psnAvatarUrl?: string | null;
    psnLastConnectedAt?: Date | null;
    psnLastError?: string | null;
    steamId?: string | null;
    steamId64?: string | null;
    steamPersonaName?: string | null;
    steamAvatarUrl?: string | null;
    steamProfileUrl?: string | null;
    steamLevel?: number | null;
    steamVisibility?: number | null;
    steamLastConnectedAt?: Date | null;
    steamLastError?: string | null;
    raEnabled?: boolean;
    raUsername?: string | null;
    raApiKey?: string | null;
    exophaseUrl?: string | null;
    psnProfilesUrl?: string | null;
  }
) {
  await getUserPrefs(userId);
  return prisma.userPrefs.update({ where: { userId }, data });
}
