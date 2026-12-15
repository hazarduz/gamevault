// Thin compatibility facade — the rewritten Steam achievements logic lives in server/services/steam.ts.
export {
  getSteamAppList,
  searchSteamAppList,
  syncSteamAchievements,
  applyAchievementSync,
  toHttpsSteamIcon as toHttps,
  type SteamAppEntry,
  type SteamAppMatch,
  type AchievementRow,
  type ApplyAchievementResult,
} from "@/server/services/steam";
