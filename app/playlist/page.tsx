import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import GameCard from "@/components/GameCard";
import { effectiveCoverUrl } from "@/lib/covers";

export const dynamic = "force-dynamic";

export default async function PlayListPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const games = await prisma.game.findMany({
    where: { userId: user.id, playlist: true },
    orderBy: [{ dateAdded: "desc" }, { title: "asc" }],
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-parchment sm:text-3xl">
          Play List
        </h1>
        <p className="mt-1 text-sm text-mute">
          {games.length} {games.length === 1 ? "game" : "games"} queued up to play next.
        </p>
      </div>

      {games.length === 0 ? (
        <div className="gv-surface py-20 text-center">
          <p className="font-display text-lg text-parchment">Nothing on your play list yet.</p>
          <p className="mt-2 text-sm text-mute">
            Queue titles from the{" "}
            <Link href="/picker" className="text-amber hover:underline">
              Game Picker
            </Link>{" "}
            or any game&rsquo;s detail page.
          </p>
        </div>
      ) : (
        <div className="gv-grid-large">
          {games.map((g) => (
            <GameCard
              key={g.id}
              id={g.id}
              title={g.title}
              platform={g.platform}
              coverUrl={effectiveCoverUrl(g)}
              playlist
              releaseDate={g.releaseDate ? g.releaseDate.toISOString() : null}
            />
          ))}
        </div>
      )}
    </div>
  );
}
