// Thin compatibility facade — the rewritten Steam implementation lives in server/services/steam.ts.
export {
  resolveSteamId,
  resolveSteamIdForUser,
  getOwnedGames,
  getRecentlyPlayedGames,
  getSteamPlayerSummary,
  getSteamLevel,
  testSteamConnection,
  buildSteamOpenIdUrl,
  verifySteamOpenIdCallback,
  steamLibraryCoverUrl,
  toHttpsSteamIcon,
  type SteamOwnedGame,
  type SteamPlayerSummary,
  type SteamConnectionDiagnostic,
} from "@/server/services/steam";
