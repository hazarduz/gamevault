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

async function sgdbFetch(apiKey: string, path: string): Promise<any> {
  const res = await fetch(`${API}${path}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    cache: "no-store",
  });
  if (res.status === 401) throw new Error("SteamGridDB rejected that API key.");
  const data: any = await res.json().catch(() => null);
  if (!res.ok || !data?.success) {
    throw new Error(data?.errors?.[0] || `SteamGridDB returned ${res.status}.`);
  }
  return data.data;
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
