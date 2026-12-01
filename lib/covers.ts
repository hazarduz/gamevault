// Shared by every place that renders a game's cover (server pages that
// query Prisma directly, and the client-side game detail page) so a
// user-uploaded custom cover — see app/api/games/[id]/cover-image —
// consistently takes precedence over the IGDB/Steam/PSN art in `coverUrl`.
// No server-only imports here on purpose: it runs on both sides.
export interface CoverSource {
  id: string;
  coverUrl: string | null;
  customCoverSet: boolean;
  coverImageUpdatedAt: Date | string | null;
}

export function effectiveCoverUrl(game: CoverSource): string | null {
  if (!game.customCoverSet) return game.coverUrl;
  const v = game.coverImageUpdatedAt ? new Date(game.coverImageUpdatedAt).getTime() : 0;
  return `/api/games/${game.id}/cover-image?v=${v}`;
}
