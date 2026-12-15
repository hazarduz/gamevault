import { NextResponse } from "next/server";
import { withApiHandler, requireUser, requireOwnedGame, BadRequestError } from "@/server/http";
import { applyTrophySyncForUser } from "@/server/services/psn";

export const dynamic = "force-dynamic";

export const POST = withApiHandler<{ params: { id: string } }>(async (_req, { params }) => {
  const user = await requireUser();
  const game = await requireOwnedGame(params.id, user.id);

  if (!game.psnNpCommunicationId) {
    throw new BadRequestError("This game isn't linked to a PlayStation title yet.");
  }

  const result = await applyTrophySyncForUser({
    userId: user.id,
    gameId: game.id,
    npCommunicationId: game.psnNpCommunicationId,
    npServiceName: (game.psnNpServiceName as "trophy" | "trophy2") ?? "trophy",
    titleName: game.title,
  });

  return NextResponse.json(result);
});
