// Falls back on a plain Steam Store page when a game doesn't turn up (or
// matched wrong) on IGDB — paste the store URL instead of searching by
// name. Steam's storefront API is public, keyless, and covers a lot of
// small/shovelware titles IGDB has nothing on. Its images are landscape
// banners, not the portrait cover shape the rest of the app uses, so
// this is a reasonable fallback cover rather than the ideal one —
// SteamGridDB (lib/steamgriddb.ts) is the better source for that.

const STORE_API = "https://store.steampowered.com/api/appdetails";

export function parseSteamAppId(input: string): number | null {
  const trimmed = input.trim();
  // Accept a bare appid too, not just a full URL.
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const m = trimmed.match(/\/app\/(\d+)/);
  return m ? Number(m[1]) : null;
}

export interface SteamStoreDetail {
  steamAppId: number;
  title: string;
  coverUrl: string | null;
  releaseDate: string | null; // ISO
  summary: string | null;
  genres: string[];
  developer: string | null;
  publisher: string | null;
  aggregatedRating: number | null; // Metacritic, same 0-100 scale as IGDB's
}

function parseSteamDate(raw: string | undefined): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export async function getSteamStoreDetail(appId: number): Promise<SteamStoreDetail> {
  const res = await fetch(`${STORE_API}/?appids=${appId}&cc=us&l=en`, { cache: "no-store" });
  if (!res.ok) throw new Error(`Steam Store returned ${res.status}.`);
  const data: any = await res.json();
  const entry = data?.[String(appId)];
  if (!entry?.success || !entry?.data) {
    throw new Error("That Steam Store page doesn't look like a game (or it's region-locked).");
  }
  const d = entry.data;

  return {
    steamAppId: appId,
    title: String(d.name ?? "").trim() || `Steam app ${appId}`,
    coverUrl: d.header_image ?? null,
    releaseDate: parseSteamDate(d.release_date?.date),
    summary: d.short_description ?? null,
    genres: Array.isArray(d.genres) ? d.genres.map((g: any) => g.description).filter(Boolean) : [],
    developer: Array.isArray(d.developers) && d.developers.length > 0 ? d.developers[0] : null,
    publisher: Array.isArray(d.publishers) && d.publishers.length > 0 ? d.publishers[0] : null,
    aggregatedRating: typeof d.metacritic?.score === "number" ? d.metacritic.score : null,
  };
}
