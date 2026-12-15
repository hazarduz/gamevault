import { NextResponse } from "next/server";
import { z } from "zod";
import { withApiHandler, requireUser, requireOwnedGame, parseJsonBody } from "@/server/http";
import { applyTrophySyncForUser, unlinkTrophies } from "@/server/services/psn";

export const dynamic = "force-dynamic";

const relinkSchema = z.object({
  npCommunicationId: z.string().nullable(),
  npServiceName: z.enum(["trophy", "trophy2"]).optional(),
});

export const POST = withApiHandler<{ params: { id: string } }>(async (req, { params }) => {
  const user = await requireUser();
  const game = await requireOwnedGame(params.id, user.id);
  const body = await parseJsonBody(req, relinkSchema);

  if (!body.npCommunicationId) {
    await unlinkTrophies(game.id);
    return NextResponse.json({ unlinked: true });
  }

  const result = await applyTrophySyncForUser({
    userId: user.id,
    gameId: game.id,
    npCommunicationId: body.npCommunicationId,
    npServiceName: body.npServiceName ?? "trophy",
    titleName: game.title,
  });
  return NextResponse.json(result);
});
