import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import GameCard from "@/components/GameCard";
import { effectiveCoverUrl } from "@/lib/covers";

export const dynamic = "force-dynamic";

export default async function WishlistPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const games = await prisma.game.findMany({
    where: { userId: user.id, wishlist: true },
    orderBy: [{ releaseDate: "asc" }, { title: "asc" }],
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-parchment sm:text-3xl">
          Wishlist
        </h1>
        <p className="mt-1 text-sm text-mute">
          {games.length} {games.length === 1 ? "game" : "games"} on your radar.
        </p>
      </div>

      {games.length === 0 ? (
        <div className="gv-surface py-20 text-center">
          <p className="font-display text-lg text-parchment">Nothing wishlisted yet.</p>
          <p className="mt-2 text-sm text-mute">
            Add upcoming titles from{" "}
            <Link href="/calendar" className="text-amber hover:underline">
              Release Calendar
            </Link>{" "}
            or{" "}
            <Link href="/discover" className="text-amber hover:underline">
              Discover
            </Link>
            .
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
              wishlist
              releaseDate={g.releaseDate ? g.releaseDate.toISOString() : null}
            />
          ))}
        </div>
      )}
    </div>
  );
}
