import { NextResponse } from "next/server";
import { withApiHandler, requireUser } from "@/server/http";
import { getOwnedPsnTitlesForUser, normalizeTitleForMatch } from "@/server/services/psn";

export const dynamic = "force-dynamic";

export const GET = withApiHandler(async (req) => {
  const user = await requireUser();
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  const { titles } = await getOwnedPsnTitlesForUser(user.id, { includePlaytime: false });

  const normQ = normalizeTitleForMatch(q);
  const filtered = normQ
    ? titles.filter(
        (t) =>
          normalizeTitleForMatch(t.name).includes(normQ) ||
          t.name.toLowerCase().includes(q.toLowerCase())
      )
    : titles;

  return NextResponse.json(
    filtered.slice(0, 40).map((t) => ({
      npCommunicationId: t.npCommunicationId,
      npServiceName: t.npServiceName,
      name: t.name,
      platform: t.platform,
      defined: t.defined,
      earned: t.earned,
    }))
  );
});
