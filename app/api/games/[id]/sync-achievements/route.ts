import { NextResponse } from "next/server";
import { getSteamApiKey } from "@/lib/settings";
import { withApiHandler, requireUser, requireOwnedGame, BadRequestError } from "@/server/http";
import { resolveSteamIdForUser, applyAchievementSync } from "@/server/services/steam";

export const dynamic = "force-dynamic";

export const POST = withApiHandler<{ params: { id: string } }>(async (_req, { params }) => {
  const user = await requireUser();
  const game = await requireOwnedGame(params.id, user.id);

  const appId = game.steamAchievementsAppId ?? game.steamAppId;
  if (!appId) {
    throw new BadRequestError("This game isn't linked to a Steam app yet.");
  }

  const apiKey = await getSteamApiKey();
  if (!apiKey) throw new BadRequestError("No Steam Web API key configured by the admin.");
  const steamId64 = await resolveSteamIdForUser(user.id, apiKey);

  const result = await applyAchievementSync(game.id, appId, steamId64, apiKey);
  return NextResponse.json(result);
});
