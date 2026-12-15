import type { Game } from "@prisma/client";

// Shared by the server home page and the client SortSelect control.
// Plain module (no "use client") so both server and client can import it.

export const SORT_OPTIONS = [
  { value: "played-desc", label: "Recently played" },
  { value: "playtime-desc", label: "Most played (hours)" },
  { value: "name", label: "Name (A–Z)" },
  { value: "name-desc", label: "Name (Z–A)" },
  { value: "score-desc", label: "IGDB score (high → low)" },
  { value: "value-desc", label: "Current value (high → low)" },
  { value: "added-desc", label: "Recently added" },
  { value: "released-desc", label: "Release date (newest)" },
  { value: "rating-desc", label: "My rating (high → low)" },
  { value: "status", label: "Play status (unplayed first)" },
] as const;

const STATUS_ORDER: Record<string, number> = {
  unplayed: 0,
  in_progress: 1,
  played_previously: 2,
  completed: 3,
  platinum: 4,
};

export type SortValue = (typeof SORT_OPTIONS)[number]["value"];

export const DEFAULT_SORT: SortValue = "played-desc";

export function isSortValue(v: string | undefined | null): v is SortValue {
  return !!v && SORT_OPTIONS.some((o) => o.value === v);
}

// CIB -> Loose -> New, matching how the collection total and GameCard pick a value.
export function currentValue(g: Pick<Game, "valueCibGbp" | "valueLooseGbp" | "valueNewGbp">): number | null {
  const v = g.valueCibGbp ?? g.valueLooseGbp ?? g.valueNewGbp;
  return v == null ? null : Number(v);
}

type SortableGame = Pick<
  Game,
  | "title"
  | "lastPlayedAt"
  | "playtimeMinutes"
  | "aggregatedRating"
  | "valueCibGbp"
  | "valueLooseGbp"
  | "valueNewGbp"
  | "dateAdded"
  | "releaseDate"
  | "personalRating"
  | "playStatus"
>;

export function sortGames<T extends SortableGame>(games: T[], sort: SortValue): T[] {
  const byName = (a: T, b: T) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: "base" });

  // Highest first, missing values pushed to the end, ties broken by title.
  const desc =
    (get: (g: T) => number | null) => (a: T, b: T) => {
      const av = get(a);
      const bv = get(b);
      if (av == null && bv == null) return byName(a, b);
      if (av == null) return 1;
      if (bv == null) return -1;
      return bv - av || byName(a, b);
    };

  const sorted = [...games];
  switch (sort) {
    case "played-desc":
      return sorted.sort(desc((g) => g.lastPlayedAt?.getTime() ?? null));
    case "playtime-desc":
      return sorted.sort(desc((g) => (g.playtimeMinutes && g.playtimeMinutes > 0 ? g.playtimeMinutes : null)));
    case "name-desc":
      return sorted.sort((a, b) => byName(b, a));
    case "score-desc":
      return sorted.sort(desc((g) => g.aggregatedRating));
    case "value-desc":
      return sorted.sort(desc(currentValue));
    case "added-desc":
      return sorted.sort(desc((g) => g.dateAdded?.getTime() ?? null));
    case "released-desc":
      return sorted.sort(desc((g) => g.releaseDate?.getTime() ?? null));
    case "rating-desc":
      return sorted.sort(desc((g) => g.personalRating));
    case "status":
      return sorted.sort(
        (a, b) =>
          (STATUS_ORDER[a.playStatus] ?? 0) - (STATUS_ORDER[b.playStatus] ?? 0) ||
          byName(a, b)
      );
    case "name":
    default:
      return sorted.sort(byName);
  }
}
