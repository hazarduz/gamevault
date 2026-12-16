// Community-sourced cover/"grid" art (https://www.steamgriddb.com) — the
// portrait cover shape this app uses throughout, which neither IGDB nor
// Steam's own storefront API reliably has for every game. Requires a
// personal API key (lib/settings.ts's getSteamGridDbApiKey), free to get
// at steamgriddb.com/profile/preferences/api.

const API = "https://www.steamgriddb.com/api/v2";
// Close to this app's 3:4 card aspect; SteamGridDB only offers a fixed
// set of dimensions, not arbitrary sizes.
const DIMENSIONS = "600x900,342x482,660x930";

export interface GridCandidate {
  id: number;
  url: string;
  thumb: string;
  width: number;
  height: number;
  gameName: string;
}

export class SteamGridDbError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = "SteamGridDbError";
  }
}

async function sgdbFetch(apiKey: string, path: string): Promise<any[]> {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  });
  if (res.status === 404) return [];
  if (res.status === 401) {
    throw new SteamGridDbError("SteamGridDB rejected that API key.", 400);
  }
  if (res.status === 429) {
    throw new SteamGridDbError("SteamGridDB rate limit reached — try again in a moment.", 429);
  }
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    const msg = String(data?.errors?.[0] ?? "");
    if (/not found/i.test(msg)) return [];
    throw new SteamGridDbError(msg || `SteamGridDB returned HTTP ${res.status}.`, 502);
  }
  return Array.isArray(data.data) ? data.data : [];
}

function toCandidates(rows: any[], gameName: string): GridCandidate[] {
  return (rows ?? [])
    .filter((r) => !r.nsfw && !r.humor)
    .map((r) => ({
      id: r.id,
      url: r.url,
      thumb: r.thumb ?? r.url,
      width: r.width,
      height: r.height,
      gameName,
    }));
}

async function getGridsByGameId(apiKey: string, gameId: number, gameName: string) {
  const rows = await sgdbFetch(apiKey, `/grids/game/${gameId}?dimensions=${DIMENSIONS}`);
  return toCandidates(rows, gameName);
}

export async function getGridsBySteamAppId(
  apiKey: string,
  steamAppId: number
): Promise<GridCandidate[]> {
  const rows = await sgdbFetch(apiKey, `/grids/steam/${steamAppId}?dimensions=${DIMENSIONS}`);
  return toCandidates(rows, "");
}

// No linked Steam app to go on — autocomplete-search by title instead,
// then pull grids for the top few matches (not just the first guess) so
// a slightly-off top result doesn't hide the right game entirely.
export async function searchGridsByTitle(
  apiKey: string,
  query: string,
  maxGames = 3,
  maxResults = 36
): Promise<GridCandidate[]> {
  const games = await sgdbFetch(apiKey, `/search/autocomplete/${encodeURIComponent(query)}`);
  const top = (games ?? []).slice(0, maxGames);
  const perGame = await Promise.all(
    top.map((g: any) =>
      getGridsByGameId(apiKey, g.id, g.name).catch(() => [] as GridCandidate[])
    )
  );
  return perGame.flat().slice(0, maxResults);
}
