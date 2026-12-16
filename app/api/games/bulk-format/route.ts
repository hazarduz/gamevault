import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { isDigitalOnlyPlatform } from "@/lib/platforms";
import { withApiHandler, requireUser, parseJsonBody } from "@/server/http";

export const dynamic = "force-dynamic";

const bulkFormatSchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
  format: z.enum(["Physical", "Digital"]),
});

// POST /api/games/bulk-format { ids: string[], format: "Physical" | "Digital" }
// Updates the media format for the given games owned by the signed-in user.
// Switching to Digital clears physical-only condition and market price fields;
// switching to Physical preserves existing conditions, defaults missing ones
// to "Complete in box", and skips digital-only platforms (e.g. PC).
export const POST = withApiHandler(async (req) => {
  const user = await requireUser();
  const { ids, format } = await parseJsonBody(req, bulkFormatSchema);

  const unique = Array.from(new Set(ids));
  const games = await prisma.game.findMany({
    where: { id: { in: unique }, userId: user.id },
    select: { id: true, platform: true, condition: true },
  });

  if (games.length === 0) {
    return NextResponse.json({ updated: 0, skippedDigitalOnly: 0 });
  }

  if (format === "Digital") {
    const result = await prisma.game.updateMany({
      where: { id: { in: games.map((g) => g.id) }, userId: user.id },
      data: {
        format: "Digital",
        condition: null,
        valueLooseGbp: null,
        valueCibGbp: null,
        valueNewGbp: null,
        valueUpdatedAt: null,
        valueSource: null,
      },
    });
    return NextResponse.json({ updated: result.count, skippedDigitalOnly: 0 });
  }

  const eligible = games.filter((g) => !isDigitalOnlyPlatform(g.platform));
  const skippedDigitalOnly = games.length - eligible.length;

  if (eligible.length === 0) {
    return NextResponse.json({ updated: 0, skippedDigitalOnly });
  }

  const needsDefaultCondition = eligible.filter((g) => !g.condition).map((g) => g.id);
  const keepsCondition = eligible.filter((g) => !!g.condition).map((g) => g.id);

  const ops = [];
  if (needsDefaultCondition.length > 0) {
    ops.push(
      prisma.game.updateMany({
        where: { id: { in: needsDefaultCondition }, userId: user.id },
        data: { format: "Physical", condition: "Complete in box" },
      })
    );
  }
  if (keepsCondition.length > 0) {
    ops.push(
      prisma.game.updateMany({
        where: { id: { in: keepsCondition }, userId: user.id },
        data: { format: "Physical" },
      })
    );
  }

  const results = await prisma.$transaction(ops);
  const updated = results.reduce((sum, r) => sum + r.count, 0);

  return NextResponse.json({ updated, skippedDigitalOnly });
});
