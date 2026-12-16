import { Suspense } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Plus, Library, Trophy, Clock, Coins, CheckCircle2 } from "lucide-react";
import { getCurrentUser } from "@/lib/session";
import { getUserPrefs } from "@/lib/prefs";
import { parseScoreBands } from "@/lib/score-badge";
import { parseStatusColors } from "@/lib/play-status";
import { DEFAULT_SORT } from "@/lib/sort-games";
import { DEFAULT_VIEW } from "@/lib/view-mode";
import { platformStatsKind, getPsnStats, getSteamStats } from "@/lib/platform-stats";
import { getSettings } from "@/lib/settings";
import { queryUserCollection } from "@/server/services/collection";
import CollectionGrid from "@/components/CollectionGrid";
import SortSelect from "@/components/SortSelect";
import ViewSelect from "@/components/ViewSelect";
import FilterBar, { ActiveFilterChips } from "@/components/FilterBar";
import PlatformStatsBanner from "@/components/PlatformStatsBanner";
import Pagination from "@/components/Pagination";
import SyncControls from "@/components/SyncControls";
import SearchBox from "@/components/SearchBox";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: {
    q?: string;
    sort?: string;
    platform?: string;
    status?: string;
    media?: string;
    view?: string;
    page?: string;
  };
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const pageNum = parseInt(searchParams.page ?? "1", 10) || 1;

  const [prefs, instanceSettings, collection] = await Promise.all([
    getUserPrefs(user.id),
    getSettings(),
    queryUserCollection({
      userId: user.id,
      q: searchParams.q,
      platform: searchParams.platform,
      status: searchParams.status,
      media: searchParams.media,
      sort: searchParams.sort,
      view: searchParams.view,
      page: pageNum,
    }),
  ]);

  const { items, platforms, overview, pagination, filters } = collection;
  const scoreBands = parseScoreBands(prefs.scoreBadgeBands);
  const statusColors = parseStatusColors(prefs.statusColors);
  const hasSteamGridDb = !!(instanceSettings.steamGridDbApiKey || process.env.STEAMGRIDDB_API_KEY);

  const statsKind = platformStatsKind(filters.platform);
  const psnStats = statsKind === "psn" ? await getPsnStats(user.id) : null;
  const steamStatsRaw = statsKind === "steam" ? await getSteamStats(user.id) : null;
  const steamStats = steamStatsRaw && steamStatsRaw.pcGames > 0 ? steamStatsRaw : null;

  const keep: Record<string, string> = {};
  if (filters.sort !== DEFAULT_SORT) keep.sort = filters.sort;
  if (filters.platform) keep.platform = filters.platform;
  if (filters.status) keep.status = filters.status;
  if (filters.media) keep.media = filters.media;
  if (filters.view !== DEFAULT_VIEW) keep.view = filters.view;

  const totalHours = Math.round(overview.totalPlaytimeMinutes / 60);
  const doneCount = overview.completedGames + overview.platinumGames;

  return (
    <div className="space-y-5">
      {/* Header & contextual library summary */}
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-parchment sm:text-3xl">
              {filters.platform ? filters.platform : "Your collection"}
            </h1>
            {overview.totalGames > 0 && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-mute">
                <span className="inline-flex items-center gap-1.5">
                  <Library className="h-3.5 w-3.5 text-amber" />
                  <strong className="font-semibold tabular-nums text-parchment">
                    {overview.totalGames.toLocaleString()}
                  </strong>
                  {overview.totalGames === 1 ? "game" : "games"}
                </span>

                {doneCount > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-teal" />
                    <strong className="font-semibold tabular-nums text-parchment">
                      {doneCount}
                    </strong>
                    finished
                  </span>
                )}

                {overview.platinumGames > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <Trophy className="h-3.5 w-3.5 text-amber" />
                    <strong className="font-semibold tabular-nums text-parchment">
                      {overview.platinumGames}
                    </strong>
                    100% / plat
                  </span>
                )}

                {totalHours > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 text-mute" />
                    <strong className="font-semibold tabular-nums text-parchment">
                      {totalHours.toLocaleString()}h
                    </strong>
                    played
                  </span>
                )}

                {overview.totalValueGbp > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <Coins className="h-3.5 w-3.5 text-amber" />
                    <strong className="font-semibold tabular-nums text-amber">
                      £{overview.totalValueGbp.toFixed(2)}
                    </strong>
                    est. value
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Fluid responsive toolbar — balanced rows on phones, single row on desktop */}
        <div className="gv-surface relative z-[25] flex flex-col gap-2 p-2.5 lg:flex-row lg:items-center">
          <SearchBox initialQuery={filters.q ?? ""} keep={keep} />

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:ml-auto">
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <Suspense fallback={null}>
                <FilterBar platforms={platforms} />
              </Suspense>
              <div className="min-w-0 flex-1 sm:flex-initial">
                <Suspense fallback={null}>
                  <SortSelect current={filters.sort} />
                </Suspense>
              </div>
            </div>

            <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
              <Suspense fallback={null}>
                <ViewSelect current={filters.view} />
              </Suspense>
              <SyncControls pageGameIds={items.map((g) => g.id)} />
            </div>
          </div>
        </div>

        <Suspense fallback={null}>
          <ActiveFilterChips />
        </Suspense>
      </div>

      {psnStats && <PlatformStatsBanner kind="psn" psn={psnStats} />}
      {steamStats && <PlatformStatsBanner kind="steam" steam={steamStats} />}

      {pagination.totalCount === 0 ? (
        <div className="gv-surface flex flex-col items-center justify-center px-6 py-20 text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber/15 text-amber">
            <Library className="h-6 w-6" />
          </div>
          <p className="font-display text-lg font-semibold text-parchment">
            {filters.filtered ? "Nothing matches those filters." : "Your vault is empty."}
          </p>
          <p className="mt-1.5 max-w-sm text-sm text-mute">
            {filters.filtered
              ? "Try loosening a filter, switching platform, or clearing your search query."
              : "Add your first physical or digital game, or connect Steam & PlayStation in Settings to import automatically."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            {filters.filtered ? (
              <Link href="/" className="btn-secondary">
                Clear all filters
              </Link>
            ) : (
              <>
                <Link href="/games/add" className="btn-primary">
                  <Plus className="h-4 w-4" />
                  Add a game
                </Link>
                <Link href="/settings?tab=connections" className="btn-secondary">
                  Connect Steam or PlayStation
                </Link>
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          <CollectionGrid
            games={items}
            prefs={{
              scoreBadgeEnabled: prefs.scoreBadgeEnabled,
              scoreBands,
              statusBadgeEnabled: prefs.statusBadgeEnabled,
              statusColors,
              dimCompleted: prefs.dimCompleted,
              dimPlayedPreviously: prefs.dimPlayedPreviously,
              dimStrength: prefs.dimStrength,
            }}
            view={filters.view}
            hasSteamGridDb={hasSteamGridDb}
          />
          <Pagination
            page={pagination.page}
            totalPages={pagination.totalPages}
            keep={{ ...keep, ...(filters.q ? { q: filters.q } : {}) }}
          />
        </>
      )}
    </div>
  );
}
