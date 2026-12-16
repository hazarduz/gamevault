"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowLeft,
  ChevronDown,
  Eye,
  EyeOff,
  Image as ImageIcon,
  ListChecks,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import { PLATFORM_OPTIONS, isDigitalOnlyPlatform, mightHaveRaSupport } from "@/lib/platforms";
import { PLAY_STATUS_OPTIONS } from "@/lib/play-status";
import MediaIcon from "@/components/MediaIcon";
import { TROPHY_TIER_COLORS, TROPHY_TIER_LABELS } from "@/lib/trophy-colors";
import { effectiveCoverUrl } from "@/lib/covers";
import type { IgdbSearchResult } from "@/lib/igdb";
import type { SteamStoreDetail } from "@/lib/steam-store";
import type { GridCandidate } from "@/lib/steamgriddb";

interface Trophy {
  id: string;
  psnTrophyId?: number;
  groupId: string;
  groupName?: string | null;
  sortOrder: number;
  name: string;
  description: string | null;
  iconUrl: string | null;
  type: "bronze" | "silver" | "gold" | "platinum";
  hidden: boolean;
  rarityPct: number | null;
  earned: boolean;
  earnedAt: string | null;
}

interface Achievement {
  id: string;
  steamApiName?: string;
  sortOrder: number;
  name: string;
  description: string | null;
  iconUrl: string | null;
  iconGrayUrl: string | null;
  globalPct: number | null;
  hidden?: boolean;
  earned: boolean;
  earnedAt: string | null;
}

interface RetroAchievement {
  id: string;
  sortOrder: number;
  name: string;
  description: string | null;
  iconUrl: string | null;
  points: number;
  earned: boolean;
  earnedAt: string | null;
  hardcore: boolean;
}

// Platforms where a Steam release essentially never exists — everything
// else gets an Achievements section (with a link-it hint when unlinked),
// since any of them, PC included, can be cross-referenced to Steam.
const NO_STEAM_PLATFORMS = new Set([
  "SNES", "NES", "Game Boy Advance", "Game Boy Color", "Game Boy",
  "Nintendo DS", "Nintendo 3DS", "Nintendo 64", "GameCube", "Wii", "Wii U",
  "PlayStation 1", "PlayStation 2", "PSP",
]);
function mightHaveSteamRelease(platform: string): boolean {
  return !NO_STEAM_PLATFORMS.has(platform);
}

interface Game {
  id: string;
  title: string;
  platform: string;
  region: string | null;
  condition: string | null;
  format: string;
  playStatus: string;
  wishlist: boolean;
  playlist: boolean;
  notes: string | null;
  coverUrl: string | null;
  releaseDate: string | null;
  summary: string | null;
  genres: string[];
  developer: string | null;
  publisher: string | null;
  igdbId: number | null;
  aggregatedRating: number | null;
  customCoverSet: boolean;
  coverImageUpdatedAt: string | null;
  lastPlayedAt: string | null;
  playtimeMinutes: number | null;
  playtime2WeeksMinutes: number | null;
  valueLooseGbp: number | null;
  valueCibGbp: number | null;
  valueNewGbp: number | null;
  valueUpdatedAt: string | null;
  valueSource: string | null;
  hltbMainHours: number | null;
  hltbMainExtraHours: number | null;
  hltbCompletionistHours: number | null;
  hltbUpdatedAt: string | null;
  psnNpCommunicationId: string | null;
  trophiesSyncedAt: string | null;
  trophies: Trophy[];
  steamAppId: number | null;
  steamAchievementsAppId: number | null;
  steamAchievementsSyncedAt: string | null;
  achievements: Achievement[];
  raGameId: number | null;
  raSyncedAt: string | null;
  retroAchievements: RetroAchievement[];
}

function looksLikePlayStation(platform: string): boolean {
  return /playstation|ps ?[1-5]|vita|psp/i.test(platform);
}

interface PsnSearchResult {
  npCommunicationId: string;
  npServiceName: "trophy" | "trophy2";
  name: string;
  platform: string;
  defined: { bronze: number; silver: number; gold: number; platinum: number };
  earned: { bronze: number; silver: number; gold: number; platinum: number };
}

export default function GameDetailPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [game, setGame] = useState<Game | null>(null);
  const [loading, setLoading] = useState(true);
  const [priceLoading, setPriceLoading] = useState(false);
  const [hltbLoading, setHltbLoading] = useState(false);
  const [igdbLoading, setIgdbLoading] = useState(false);
  const [trophyLoading, setTrophyLoading] = useState(false);
  const [achievementLoading, setAchievementLoading] = useState(false);
  const [raLoading, setRaLoading] = useState(false);
  const [psnSearchOpen, setPsnSearchOpen] = useState(false);
  const [psnQuery, setPsnQuery] = useState("");
  const [psnSearching, setPsnSearching] = useState(false);
  const [psnResults, setPsnResults] = useState<PsnSearchResult[] | null>(null);
  const [psnLinkingId, setPsnLinkingId] = useState<string | null>(null);
  const [coverUploading, setCoverUploading] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [matchQuery, setMatchQuery] = useState("");
  const [matchSearching, setMatchSearching] = useState(false);
  const [matchResults, setMatchResults] = useState<IgdbSearchResult[] | null>(null);
  const [matchApplyingId, setMatchApplyingId] = useState<number | null>(null);
  const [storeUrlInput, setStoreUrlInput] = useState("");
  const [storeLookupBusy, setStoreLookupBusy] = useState(false);
  const [storeResult, setStoreResult] = useState<SteamStoreDetail | null>(null);
  const [storeApplying, setStoreApplying] = useState(false);
  const [hasSteamGridDb, setHasSteamGridDb] = useState(false);
  const [gridOpen, setGridOpen] = useState(false);
  const [gridQuery, setGridQuery] = useState("");
  const [gridSearching, setGridSearching] = useState(false);
  const [gridResults, setGridResults] = useState<GridCandidate[] | null>(null);
  const [gridError, setGridError] = useState<string | null>(null);
  const [gridApplyingId, setGridApplyingId] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  // Stable keys (`psn:...` / `steam:...`) whose hidden details the user has
  // chosen to peek at early. Using stable keys rather than DB row ids keeps
  // revealed items open across a live achievement/trophy refresh.
  const [revealedTrophies, setRevealedTrophies] = useState<Set<string>>(new Set());
  const [autoSyncedHiddenSteam, setAutoSyncedHiddenSteam] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);

  useEffect(() => {
    fetch(`/api/games/${params.id}`)
      .then((r) => r.json())
      .then((data) => setGame(data && !data.error ? data : null))
      .finally(() => setLoading(false));
    // Clicking to a different game reuses this component — drop any
    // re-match search state from the previous one.
    setPsnSearchOpen(false);
    setPsnResults(null);
    setPsnQuery("");
    setMatchOpen(false);
    setMatchResults(null);
    setMatchQuery("");
    setStoreUrlInput("");
    setStoreResult(null);
    setGridOpen(false);
    setGridResults(null);
    setGridError(null);
    setGridQuery("");
    setToolsOpen(false);
    setRevealedTrophies(new Set());
    setAutoSyncedHiddenSteam(false);
  }, [params.id]);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => setHasSteamGridDb(!!d.hasSteamGridDbApiKey))
      .catch(() => {});
  }, []);

  async function patch(fields: Partial<Game>) {
    setSaving(true);
    const res = await fetch(`/api/games/${params.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    });
    const updated = await res.json();
    // The PATCH response is the bare game row — merge so the trophies /
    // achievements arrays loaded by the initial GET survive an edit.
    setGame((prev) => (prev ? { ...prev, ...updated } : updated));
    setSaving(false);
  }

  async function fetchPrice() {
    if (!game) return;
    setPriceLoading(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/enrich/price", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId: game.id, title: game.title, platform: game.platform, region: game.region }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setGame((g) => g && { ...g, valueLooseGbp: data.loose, valueCibGbp: data.cib, valueNewGbp: data.new, valueUpdatedAt: new Date().toISOString() });
      setStatusMsg(`Matched "${data.matchedTitle}" on PriceCharting.`);
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setPriceLoading(false);
    }
  }

  async function fetchHltb() {
    if (!game) return;
    setHltbLoading(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/enrich/hltb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gameId: game.id, title: game.title }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setGame((g) => g && {
        ...g,
        hltbMainHours: data.matched.mainHours,
        hltbMainExtraHours: data.matched.mainExtraHours,
        hltbCompletionistHours: data.matched.completionistHours,
        hltbUpdatedAt: new Date().toISOString(),
      });
      setStatusMsg(`Matched "${data.matched.title}" on HowLongToBeat.`);
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setHltbLoading(false);
    }
  }

  async function refreshIgdbScore() {
    if (!game?.igdbId) return;
    setIgdbLoading(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/igdb/search?igdbId=${game.igdbId}`);
      const detail = await res.json();
      if (!res.ok) throw new Error(detail.error ?? "IGDB lookup failed");
      const rating: number | null = detail.aggregatedRating ?? null;
      await patch({ aggregatedRating: rating });
      setStatusMsg(
        rating != null
          ? `IGDB score updated to ${Math.round(rating)}.`
          : "IGDB has no critic score for this game yet."
      );
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setIgdbLoading(false);
    }
  }

  async function syncTrophies() {
    if (!game) return;
    setTrophyLoading(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/games/${game.id}/sync-trophies`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Trophy sync failed");
      const refreshed = await fetch(`/api/games/${game.id}`).then((r) => r.json());
      setGame(refreshed);
      setStatusMsg(
        `Synced ${data.trophyCount} trophies — ${data.earnedCount} earned` +
          (data.platinumEarned ? ", including the platinum." : ".")
      );
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setTrophyLoading(false);
    }
  }

  async function searchPsn() {
    if (!psnQuery.trim()) return;
    setPsnSearching(true);
    setPsnResults(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/psn/search-titles?q=${encodeURIComponent(psnQuery)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Search failed");
      setPsnResults(data.matches);
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setPsnSearching(false);
    }
  }

  async function linkPsn(candidate: PsnSearchResult) {
    if (!game) return;
    setPsnLinkingId(candidate.npCommunicationId);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/games/${game.id}/relink-psn`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          npCommunicationId: candidate.npCommunicationId,
          npServiceName: candidate.npServiceName,
          psnName: candidate.name,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Link failed");
      const refreshed = await fetch(`/api/games/${game.id}`).then((r) => r.json());
      setGame(refreshed);
      setPsnSearchOpen(false);
      setPsnResults(null);
      setPsnQuery("");
      setStatusMsg(
        `Linked "${candidate.name}" — ${data.trophyCount} trophies, ${data.earnedCount} earned.`
      );
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setPsnLinkingId(null);
    }
  }

  async function unlinkPsn() {
    if (!game) return;
    if (!confirm("Unlink this game from PSN? Its trophy list will be cleared.")) return;
    setTrophyLoading(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/games/${game.id}/relink-psn`, { method: "DELETE" });
      if (!res.ok) throw new Error("Unlink failed");
      const refreshed = await fetch(`/api/games/${game.id}`).then((r) => r.json());
      setGame(refreshed);
      setStatusMsg("Unlinked from PSN.");
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setTrophyLoading(false);
    }
  }

  async function syncAchievements(opts: { quiet?: boolean } = {}) {
    if (!game) return;
    setAchievementLoading(true);
    if (!opts.quiet) setStatusMsg(null);
    try {
      const res = await fetch(`/api/games/${game.id}/sync-achievements`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Achievement sync failed");
      const refreshed = await fetch(`/api/games/${game.id}`).then((r) => r.json());
      setGame(refreshed);
      if (!opts.quiet) {
        setStatusMsg(`Synced ${data.achievementCount} achievements — ${data.earnedCount} earned.`);
      }
    } catch (e: any) {
      if (!opts.quiet) setStatusMsg(e.message);
    } finally {
      setAchievementLoading(false);
    }
  }

  function trophyRevealKey(t: Trophy): string {
    return `psn:${t.groupId}:${t.psnTrophyId ?? t.name}`;
  }

  function achievementRevealKey(a: Achievement): string {
    return `steam:${a.steamApiName ?? a.name}`;
  }

  function toggleHiddenReveal(
    key: string,
    opts?: { backfillSteam?: boolean }
  ) {
    let revealing = false;
    setRevealedTrophies((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
        revealing = true;
      }
      return next;
    });

    if (revealing && opts?.backfillSteam && !autoSyncedHiddenSteam && !achievementLoading) {
      setAutoSyncedHiddenSteam(true);
      void syncAchievements({ quiet: true });
    }
  }

  function toggleAllHidden(
    keys: string[],
    revealAll: boolean,
    opts?: { backfillSteam?: boolean }
  ) {
    setRevealedTrophies((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (revealAll) next.add(k);
        else next.delete(k);
      }
      return next;
    });

    if (revealAll && opts?.backfillSteam && !autoSyncedHiddenSteam && !achievementLoading) {
      setAutoSyncedHiddenSteam(true);
      void syncAchievements({ quiet: true });
    }
  }

  async function syncRetroAchievements() {
    if (!game) return;
    setRaLoading(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/games/${game.id}/sync-retroachievements`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "RetroAchievements sync failed");
      const refreshed = await fetch(`/api/games/${game.id}`).then((r) => r.json());
      setGame(refreshed);
      setStatusMsg(`Synced ${data.achievementCount} achievements — ${data.earnedCount} earned.`);
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setRaLoading(false);
    }
  }

  async function handleDelete() {
    if (!confirm("Remove this game from your collection?")) return;
    await fetch(`/api/games/${params.id}`, { method: "DELETE" });
    router.push("/");
  }

  async function uploadCover(file: File) {
    if (!game) return;
    setCoverUploading(true);
    setStatusMsg(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/games/${game.id}/cover-image`, { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Upload failed");
      setGame((g) => g && { ...g, customCoverSet: true, coverImageUpdatedAt: data.updatedAt });
      setStatusMsg("Custom cover art saved.");
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setCoverUploading(false);
    }
  }

  async function removeCover() {
    if (!game || !game.customCoverSet) return;
    if (!confirm("Remove the custom cover and go back to the official art?")) return;
    setCoverUploading(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/games/${game.id}/cover-image`, { method: "DELETE" });
      if (!res.ok) throw new Error("Couldn't remove the custom cover.");
      setGame((g) => g && { ...g, customCoverSet: false, coverImageUpdatedAt: null });
      setStatusMsg("Back to the official art.");
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setCoverUploading(false);
    }
  }

  async function searchMatch() {
    if (!matchQuery.trim()) return;
    setMatchSearching(true);
    setMatchResults(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/igdb/search?q=${encodeURIComponent(matchQuery)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Search failed");
      setMatchResults(data);
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setMatchSearching(false);
    }
  }

  async function applyMatch(hit: IgdbSearchResult) {
    if (!game) return;
    setMatchApplyingId(hit.igdbId);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/igdb/search?igdbId=${hit.igdbId}`);
      const detail = await res.json();
      if (!res.ok) throw new Error(detail.error ?? "Couldn't load that match's details.");

      const patchRes = await fetch(`/api/games/${game.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          igdbId: detail.igdbId,
          title: detail.title,
          coverUrl: detail.coverUrl,
          releaseDate: detail.releaseDate,
          summary: detail.summary,
          genres: detail.genres,
          developer: detail.developer,
          publisher: detail.publisher,
          aggregatedRating: detail.aggregatedRating,
        }),
      });
      const updated = await patchRes.json();
      if (!patchRes.ok) {
        throw new Error(
          updated.error === "Update failed"
            ? "Couldn't apply that match — you may already have this game linked to another entry."
            : updated.error ?? "Couldn't apply that match."
        );
      }
      setGame((g) => g && { ...g, ...updated });
      setMatchOpen(false);
      setMatchResults(null);
      setMatchQuery("");
      setStatusMsg(`Re-matched to "${detail.title}".`);
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setMatchApplyingId(null);
    }
  }

  async function lookupSteamStore() {
    if (!storeUrlInput.trim()) return;
    setStoreLookupBusy(true);
    setStoreResult(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/steam-store/lookup?url=${encodeURIComponent(storeUrlInput)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Lookup failed");
      setStoreResult(data);
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setStoreLookupBusy(false);
    }
  }

  async function applyStoreMatch() {
    if (!game || !storeResult) return;
    setStoreApplying(true);
    setStatusMsg(null);
    try {
      const patchBody: Record<string, unknown> = {
        title: storeResult.title,
        coverUrl: storeResult.coverUrl,
        releaseDate: storeResult.releaseDate,
        summary: storeResult.summary,
        genres: storeResult.genres,
        developer: storeResult.developer,
        publisher: storeResult.publisher,
      };
      if (storeResult.aggregatedRating != null) patchBody.aggregatedRating = storeResult.aggregatedRating;
      if (!game.steamAppId) patchBody.steamAppId = storeResult.steamAppId;

      const res = await fetch(`/api/games/${game.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patchBody),
      });
      const updated = await res.json();
      if (!res.ok) {
        throw new Error(
          updated.error === "Update failed"
            ? "Couldn't apply that — the Steam app may already be linked to another game in your collection."
            : updated.error ?? "Couldn't apply that."
        );
      }
      setGame((g) => g && { ...g, ...updated });
      setMatchOpen(false);
      setStoreResult(null);
      setStoreUrlInput("");
      setStatusMsg(`Applied metadata from the Steam Store for "${storeResult.title}".`);
    } catch (e: any) {
      setStatusMsg(e.message);
    } finally {
      setStoreApplying(false);
    }
  }

  async function searchGrids(opts: { query?: string; useAppId?: boolean } = {}) {
    if (!game) return;
    const effectiveQuery = (opts.query ?? gridQuery).trim();
    const useAppId = opts.useAppId ?? false;

    const params = new URLSearchParams();
    if (useAppId && game.steamAppId) {
      params.set("appid", String(game.steamAppId));
      if (effectiveQuery) params.set("q", effectiveQuery);
    } else if (effectiveQuery) {
      params.set("q", effectiveQuery);
    } else if (game.steamAppId) {
      params.set("appid", String(game.steamAppId));
    } else {
      return;
    }

    setGridSearching(true);
    setGridResults(null);
    setGridError(null);
    try {
      const res = await fetch(`/api/steamgriddb/search?${params.toString()}`);
      const raw = await res.text();
      let data: any = null;
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch {
        // Reverse proxy may return HTML on upstream errors (502/504).
      }
      if (!res.ok) {
        throw new Error(
          data?.error ?? `SteamGridDB lookup failed (HTTP ${res.status}).`
        );
      }
      if (!Array.isArray(data)) {
        throw new Error("SteamGridDB returned an unexpected response.");
      }
      setGridResults(data);
    } catch (e: any) {
      setGridError(e?.message || "SteamGridDB lookup failed.");
    } finally {
      setGridSearching(false);
    }
  }

  function openGridModal() {
    if (!game) return;
    const initialQuery = gridQuery.trim() || game.title;
    if (!gridQuery) setGridQuery(game.title);
    setGridOpen(true);
    setGridError(null);
    if (gridResults === null && !gridSearching) {
      void searchGrids({ query: initialQuery, useAppId: !!game.steamAppId });
    }
  }

  async function applyGrid(candidate: GridCandidate) {
    if (!game) return;
    setGridApplyingId(candidate.id);
    setGridError(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/games/${game.id}/cover-image`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: candidate.url }),
      });
      const raw = await res.text();
      let data: any = null;
      try {
        data = raw ? JSON.parse(raw) : null;
      } catch {
        // Non-JSON proxy response
      }
      if (!res.ok) throw new Error(data?.error ?? `Couldn't apply that cover (HTTP ${res.status}).`);
      setGame((g) => g && { ...g, customCoverSet: true, coverImageUpdatedAt: data.updatedAt });
      setGridOpen(false);
      setStatusMsg("Custom cover art saved from SteamGridDB.");
    } catch (e: any) {
      setGridError(e?.message || "Couldn't apply that cover.");
    } finally {
      setGridApplyingId(null);
    }
  }

  if (loading) return <p className="text-mute">Loading…</p>;
  if (!game) return <p className="text-mute">Game not found.</p>;

  const coverSrc = effectiveCoverUrl(game);

  const coverArt = coverSrc ? (
    <Image src={coverSrc} alt={game.title} fill sizes="(max-width: 768px) 144px, 240px" className="object-cover" />
  ) : (
    <div className="flex h-full flex-col items-center justify-center bg-gradient-to-br from-ink-softer to-ink p-3 text-center sm:p-5">
      <span className="font-display text-xs font-semibold leading-snug text-parchment/85 line-clamp-3 sm:text-base">
        {game.title}
      </span>
      <span className="mt-1 text-[10px] uppercase tracking-wider text-mute sm:mt-1.5 sm:text-xs">
        {game.platform}
      </span>
    </div>
  );

  const metaLine = (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-mute sm:text-sm">
      <span>{game.platform}</span>
      {game.region && <span>· {game.region}</span>}
      {game.releaseDate && <span>· {game.releaseDate.slice(0, 4)}</span>}
      {game.playtimeMinutes != null && game.playtimeMinutes > 0 && (
        <span className="inline-flex items-center rounded-full border border-ink-line bg-ink-soft px-2 py-0.5 text-[11px] font-medium text-parchment sm:text-xs">
          {game.playtimeMinutes < 60
            ? `${game.playtimeMinutes}m played`
            : `${(game.playtimeMinutes / 60).toFixed(game.playtimeMinutes < 600 ? 1 : 0)}h played`}
        </span>
      )}
      {game.lastPlayedAt && (
        <span className="text-[11px] text-mute sm:text-xs">
          · Last played {new Date(game.lastPlayedAt).toLocaleDateString()}
        </span>
      )}
    </div>
  );

  const coverUploadControl = (
    <div className="flex gap-2">
      <label
        className={`btn-secondary flex-1 cursor-pointer text-center text-xs ${
          coverUploading ? "pointer-events-none opacity-60" : ""
        }`}
      >
        <Upload className="h-3.5 w-3.5" />
        <span>{coverUploading ? "Saving…" : "Upload cover art"}</span>
        <input
          type="file"
          accept="image/*"
          className="hidden"
          disabled={coverUploading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) uploadCover(file);
          }}
        />
      </label>
      {game.customCoverSet && (
        <button
          type="button"
          onClick={removeCover}
          disabled={coverUploading}
          className="btn-secondary px-2.5 text-xs"
          title="Reset to official cover art"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="w-full">
      <div className="mb-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-mute transition hover:text-parchment"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to collection</span>
        </Link>
      </div>

      {/* Mobile compact hero (< md): cover + title + primary actions visible above the fold */}
      <div className="mb-5 md:hidden">
        <div className="flex items-start gap-4">
          <div className="relative aspect-[3/4] w-28 flex-shrink-0 overflow-hidden rounded-card border border-ink-line bg-ink-softer shadow-card sm:w-36">
            {coverArt}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="font-display text-xl font-bold leading-tight tracking-tight text-parchment sm:text-2xl">
                {game.title}
              </h1>
              <MediaIcon platform={game.platform} format={game.format} />
            </div>
            {(game.wishlist || game.playlist) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {game.wishlist && (
                  <span className="rounded-full bg-amber/90 px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-wide text-black">
                    Wishlist
                  </span>
                )}
                {game.playlist && (
                  <span className="rounded-full bg-teal/90 px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-wide text-black">
                    Play List
                  </span>
                )}
              </div>
            )}
            {metaLine}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {game.wishlist && (
            <button
              type="button"
              onClick={() => patch({ wishlist: false })}
              className="btn-primary flex-1 text-xs"
            >
              Move to collection
            </button>
          )}
          <button
            type="button"
            onClick={() => patch({ playlist: !game.playlist })}
            className="btn-secondary flex-1 text-xs"
          >
            <ListChecks className="h-3.5 w-3.5" />
            <span>{game.playlist ? "On play list" : "Add to play list"}</span>
          </button>
          <button
            type="button"
            onClick={() => setToolsOpen((v) => !v)}
            aria-expanded={toolsOpen}
            className={`btn-secondary text-xs ${toolsOpen ? "border-amber/60 text-amber" : ""}`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Art &amp; match</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform duration-150 ${toolsOpen ? "rotate-180" : ""}`}
            />
          </button>
        </div>

        {toolsOpen && (
          <div className="gv-surface mt-2.5 space-y-2 p-3">
            {coverUploadControl}
            <div className="flex flex-wrap gap-2">
              {hasSteamGridDb && (
                <button
                  type="button"
                  onClick={openGridModal}
                  className="btn-secondary flex-1 text-xs"
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>SteamGridDB art</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMatchOpen((v) => !v);
                  if (!matchOpen && !matchQuery) setMatchQuery(game.title);
                }}
                className="btn-secondary flex-1 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Change match</span>
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-8 md:grid-cols-[240px_1fr] xl:grid-cols-[280px_1fr]">
        {/* Desktop left cover & action rail (md+) */}
        <aside className="hidden md:block">
          <div className="relative aspect-[3/4] w-full overflow-hidden rounded-card border border-ink-line bg-ink-softer shadow-card">
            {coverArt}
          </div>

          <div className="mt-2.5 space-y-2">
            {coverUploadControl}

            {hasSteamGridDb && (
              <button
                type="button"
                onClick={openGridModal}
                className="btn-secondary w-full text-xs"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>Search SteamGridDB for art</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMatchOpen((v) => !v);
                if (!matchOpen && !matchQuery) setMatchQuery(game.title);
              }}
              className="btn-secondary w-full text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{matchOpen ? "Close match search" : "Change match"}</span>
            </button>
          </div>

          <div className="mt-4 space-y-2 border-t border-ink-line/70 pt-4">
            {game.wishlist && (
              <button
                onClick={() => patch({ wishlist: false })}
                className="btn-primary w-full text-xs"
              >
                Move to collection
              </button>
            )}
            <button
              onClick={() => patch({ playlist: !game.playlist })}
              className="btn-secondary w-full text-xs"
            >
              <ListChecks className="h-3.5 w-3.5" />
              <span>{game.playlist ? "Remove from play list" : "Add to play list"}</span>
            </button>
            <button
              onClick={handleDelete}
              className="btn-secondary w-full text-xs text-red-400 hover:border-red-400/50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{game.wishlist ? "Remove from wishlist" : "Remove from collection"}</span>
            </button>
          </div>
        </aside>

        {gridOpen && (
          <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 pt-12 sm:pt-20"
            onClick={() => setGridOpen(false)}
          >
            <div
              className="w-full max-w-3xl rounded-card border border-ink-line bg-ink-soft p-4 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-parchment">
                  SteamGridDB cover art
                </h3>
                <button
                  type="button"
                  onClick={() => setGridOpen(false)}
                  className="text-lg leading-none text-mute hover:text-parchment"
                  aria-label="Close"
                >
                  ✕
                </button>
              </div>

              <p className="mb-2 mt-1 text-xs text-mute">
                {game.steamAppId
                  ? "Checks your linked Steam app first, or search SteamGridDB by title below."
                  : "Search by title — picks up the top few matches' art, not just the first guess."}
              </p>

              <div className="flex flex-wrap gap-2">
                <input
                  autoFocus
                  className="field flex-1"
                  placeholder="Search SteamGridDB by title…"
                  value={gridQuery}
                  onChange={(e) => setGridQuery(e.target.value)}
                  onKeyDown={(e) =>
                    e.key === "Enter" && searchGrids({ query: gridQuery, useAppId: false })
                  }
                />
                <button
                  type="button"
                  onClick={() => searchGrids({ query: gridQuery, useAppId: false })}
                  disabled={gridSearching}
                  className="btn-secondary whitespace-nowrap text-xs"
                >
                  {gridSearching ? "Searching…" : "Search"}
                </button>
              </div>

              {gridError && (
                <p className="mt-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {gridError}
                </p>
              )}

              {gridSearching && (
                <p className="mt-3 text-xs text-mute">Searching SteamGridDB…</p>
              )}

              {!gridSearching && !gridError && gridResults && (
                gridResults.length === 0 ? (
                  <p className="mt-3 rounded-md border border-ink-line bg-ink px-3 py-2.5 text-xs text-amber">
                    No SteamGridDB cover art found for &ldquo;{gridQuery.trim() || game.title}&rdquo;. Try a shorter or alternate title above, or upload your own cover image.
                  </p>
                ) : (
                  <div className="mt-3 grid max-h-[65vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                    {gridResults.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => applyGrid(c)}
                        disabled={gridApplyingId !== null}
                        className="group relative aspect-[3/4] overflow-hidden rounded border border-ink-line hover:border-amber"
                      >
                        {/* Plain <img>: SteamGridDB's CDN isn't worth adding to next.config. */}
                        <img src={c.thumb} alt="" className="h-full w-full object-cover" />
                        {gridApplyingId === c.id && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-xs text-parchment">
                            Applying…
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {matchOpen && (
          <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 pt-12 sm:pt-20"
            onClick={() => setMatchOpen(false)}
          >
            <div
              className="w-full max-w-2xl rounded-card border border-ink-line bg-ink-soft p-4 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-parchment">
                  Change match
                </h3>
                <button
                  type="button"
                  onClick={() => setMatchOpen(false)}
                  className="text-lg leading-none text-mute hover:text-parchment"
                  aria-label="Close"
                >
                  ✕
                </button>
              </div>
              <p className="mb-3 mt-1 text-xs text-mute">
                Search IGDB and pick the right release — useful when the wrong
                edition or a re-release got matched, or when you want fresh
                official art.
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  autoFocus
                  className="field flex-1"
                  placeholder="Search IGDB…"
                  value={matchQuery}
                  onChange={(e) => setMatchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && searchMatch()}
                />
                <button
                  type="button"
                  onClick={searchMatch}
                  disabled={matchSearching}
                  className="btn-secondary whitespace-nowrap text-xs"
                >
                  {matchSearching ? "Searching…" : "Search"}
                </button>
              </div>

              {matchResults && (
                matchResults.length === 0 ? (
                  <p className="mt-3 text-xs text-mute">No IGDB results for that.</p>
                ) : (
                  <div className="mt-3 max-h-[65vh] space-y-1 overflow-y-auto">
                    {matchResults.map((hit) => {
                      const busy = matchApplyingId !== null;
                      const current = hit.igdbId === game.igdbId;
                      return (
                        <div
                          key={hit.igdbId}
                          className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-ink-softer"
                        >
                          <div className="relative h-20 w-14 flex-shrink-0 overflow-hidden rounded bg-ink-softer">
                            {hit.coverUrl && (
                              <Image src={hit.coverUrl} alt="" fill className="object-cover" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm text-parchment">{hit.title}</p>
                            <p className="truncate text-xs text-mute">
                              {hit.releaseDate ? hit.releaseDate.slice(0, 4) : "Release TBA"}
                              {hit.platforms.length > 0 && ` · ${hit.platforms.join(", ")}`}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => applyMatch(hit)}
                            disabled={busy || current}
                            className="btn-primary flex-shrink-0 px-3 py-1.5 text-xs"
                          >
                            {matchApplyingId === hit.igdbId
                              ? "Applying…"
                              : current
                              ? "Current"
                              : "Use this"}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )
              )}

              <div className="mt-4 border-t border-ink-line pt-3">
                <p className="mb-2 text-xs text-mute">
                  Not on IGDB, or matched wrong? Paste its Steam Store page
                  instead — pulls the title, description, genres, and (when
                  IGDB has none) a critic score, plus a fallback cover.
                </p>
                <div className="flex flex-wrap gap-2">
                  <input
                    className="field flex-1"
                    placeholder="https://store.steampowered.com/app/..."
                    value={storeUrlInput}
                    onChange={(e) => setStoreUrlInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && lookupSteamStore()}
                  />
                  <button
                    type="button"
                    onClick={lookupSteamStore}
                    disabled={storeLookupBusy}
                    className="btn-secondary whitespace-nowrap text-xs"
                  >
                    {storeLookupBusy ? "Looking up…" : "Look up"}
                  </button>
                </div>

                {storeResult && (
                  <div className="mt-2 flex items-center gap-3 rounded-md border border-ink-line px-2 py-2">
                    <div className="h-14 w-24 flex-shrink-0 overflow-hidden rounded bg-ink-softer">
                      {storeResult.coverUrl && (
                        // Plain <img>: Steam's store CDN isn't worth adding to next.config.
                        <img
                          src={storeResult.coverUrl}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-parchment">{storeResult.title}</p>
                      <p className="truncate text-xs text-mute">
                        {storeResult.releaseDate ? storeResult.releaseDate.slice(0, 4) : "Release TBA"}
                        {storeResult.aggregatedRating != null &&
                          ` · Metacritic ${Math.round(storeResult.aggregatedRating)}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={applyStoreMatch}
                      disabled={storeApplying}
                      className="btn-primary flex-shrink-0 px-3 py-1.5 text-xs"
                    >
                      {storeApplying ? "Applying…" : "Apply"}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="min-w-0">
          <div className="hidden md:block">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-bold tracking-tight text-parchment sm:text-3xl">
                {game.title}
              </h1>
              <MediaIcon platform={game.platform} format={game.format} />
              {game.wishlist && (
                <span className="rounded-full bg-amber/90 px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-wide text-black">
                  Wishlist
                </span>
              )}
              {game.playlist && (
                <span className="rounded-full bg-teal/90 px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-wide text-black">
                  Play List
                </span>
              )}
            </div>
            {metaLine}
          </div>

          {game.summary && (
            <p className="max-w-3xl text-sm leading-relaxed text-parchment/90 md:mt-4">
              {game.summary}
            </p>
          )}

          {statusMsg && (
            <p className="mt-4 rounded-md border border-ink-line bg-ink-soft px-3 py-2 text-sm text-amber">
              {statusMsg}
            </p>
          )}

          {/* --- Value --- */}
          <section className="mt-6 md:mt-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-parchment">Current value</h2>
              {game.format !== "Digital" && (
                <button onClick={fetchPrice} disabled={priceLoading} className="btn-secondary text-xs">
                  {priceLoading ? "Looking up…" : "Fetch from PriceCharting"}
                </button>
              )}
            </div>
            {game.format === "Digital" ? (
              <div className="mt-3 grid grid-cols-3 items-end gap-2 sm:gap-3">
                {["Loose", "Complete (CIB)", "New/Sealed"].map((label) => (
                  <div key={label}>
                    <label className="label">{label}</label>
                    <span className="field block text-mute">N/A</span>
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div className="mt-3 grid grid-cols-3 items-end gap-2 sm:gap-3">
                  <ValueField label="Loose" value={game.valueLooseGbp} onSave={(v) => patch({ valueLooseGbp: v })} />
                  <ValueField label="Complete (CIB)" value={game.valueCibGbp} onSave={(v) => patch({ valueCibGbp: v })} />
                  <ValueField label="New/Sealed" value={game.valueNewGbp} onSave={(v) => patch({ valueNewGbp: v })} />
                </div>
                {game.valueUpdatedAt && (
                  <p className="mt-2 text-xs text-mute">
                    Updated {new Date(game.valueUpdatedAt).toLocaleDateString()}
                  </p>
                )}
              </>
            )}
          </section>

          {/* --- How Long To Beat --- */}
          <section className="mt-6 md:mt-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-parchment">How long to beat</h2>
              <button onClick={fetchHltb} disabled={hltbLoading} className="btn-secondary text-xs">
                {hltbLoading ? "Looking up…" : "Fetch from HowLongToBeat"}
              </button>
            </div>
            <div className="mt-3 grid grid-cols-3 items-end gap-2 sm:gap-3">
              <NumberField label="Main story (hrs)" value={game.hltbMainHours} onSave={(v) => patch({ hltbMainHours: v })} />
              <NumberField label="Main + extra (hrs)" value={game.hltbMainExtraHours} onSave={(v) => patch({ hltbMainExtraHours: v })} />
              <NumberField label="Completionist (hrs)" value={game.hltbCompletionistHours} onSave={(v) => patch({ hltbCompletionistHours: v })} />
            </div>
          </section>

          {/* --- Scores & personal details --- */}
          <section className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 md:mt-8 lg:grid-cols-3 2xl:grid-cols-5">
          <div>
            <label className="label">Platform</label>
            <select
              className="field"
              value={game.platform}
              onChange={(e) => patch({ platform: e.target.value })}
            >
              {PLATFORM_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
              {!(PLATFORM_OPTIONS as readonly string[]).includes(game.platform) && (
                <option value={game.platform}>{game.platform}</option>
              )}
            </select>
          </div>
          <div>
            <label className="label">IGDB score</label>
            <div className="flex items-center gap-2">
              <span className="field flex-1 tabular-nums">
                {game.aggregatedRating != null ? Math.round(game.aggregatedRating) : "—"}
              </span>
              {game.igdbId != null && (
                <button
                  type="button"
                  onClick={refreshIgdbScore}
                  disabled={igdbLoading}
                  className="btn-secondary whitespace-nowrap text-xs"
                >
                  {igdbLoading ? "…" : "Refresh"}
                </button>
              )}
            </div>
          </div>
          <div>
            <label className="label">Condition</label>
            {game.format === "Digital" ? (
              <span className="field block text-mute">N/A — digital</span>
            ) : (
              <select
                className="field"
                value={game.condition ?? ""}
                onChange={(e) => patch({ condition: e.target.value })}
              >
                <option>Complete in box</option>
                <option>Loose cart/disc</option>
                <option>Sealed</option>
                <option>Box only</option>
                <option>Manual only</option>
              </select>
            )}
          </div>
          <div>
            <label className="label">Play status</label>
            <select
              className="field"
              value={game.playStatus}
              onChange={(e) => patch({ playStatus: e.target.value })}
            >
              {PLAY_STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Media</label>
            <select
              className="field"
              value={game.format}
              disabled={isDigitalOnlyPlatform(game.platform)}
              onChange={(e) =>
                patch(
                  e.target.value === "Digital"
                    ? {
                        format: "Digital",
                        condition: null,
                        valueLooseGbp: null,
                        valueCibGbp: null,
                        valueNewGbp: null,
                        valueUpdatedAt: null,
                        valueSource: null,
                      }
                    : {
                        format: "Physical",
                        condition: game.condition ?? "Complete in box",
                      }
                )
              }
            >
              <option>Physical</option>
              <option>Digital</option>
            </select>
            {isDigitalOnlyPlatform(game.platform) && (
              <p className="mt-1 text-xs text-mute">PC games are digital-only.</p>
            )}
          </div>
        </section>

        {/* --- Trophies (PlayStation) --- */}
        {looksLikePlayStation(game.platform) && (() => {
          const hiddenLockedTrophies = game.trophies.filter((t) => t.hidden && !t.earned);
          const hiddenTrophyKeys = hiddenLockedTrophies.map(trophyRevealKey);
          const unrevealedTrophyCount = hiddenTrophyKeys.filter((k) => !revealedTrophies.has(k)).length;
          return (
            <section className="mt-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-parchment">Trophies</h2>
                <div className="flex flex-wrap items-center gap-2">
                  {hiddenLockedTrophies.length > 0 && (
                    <button
                      type="button"
                      onClick={() => toggleAllHidden(hiddenTrophyKeys, unrevealedTrophyCount > 0)}
                      className="btn-secondary text-xs"
                    >
                      {unrevealedTrophyCount > 0 ? (
                        <>
                          <Eye className="h-3.5 w-3.5 text-amber" />
                          <span>Reveal hidden ({unrevealedTrophyCount})</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          <span>Hide spoilers</span>
                        </>
                      )}
                    </button>
                  )}
                  {game.psnNpCommunicationId && (
                    <button
                      onClick={syncTrophies}
                      disabled={trophyLoading}
                      className="btn-secondary text-xs"
                    >
                      {trophyLoading ? "Syncing…" : "Refresh trophies"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setPsnSearchOpen((v) => !v);
                      if (!psnSearchOpen && !psnQuery) setPsnQuery(game.title);
                    }}
                    className="btn-secondary text-xs"
                  >
                    {game.psnNpCommunicationId ? "Re-match" : "Find on PSN"}
                  </button>
                </div>
              </div>

              {psnSearchOpen && (
                <div className="mt-3 rounded-md border border-ink-line bg-ink p-3">
                  <p className="mb-2 text-xs text-mute">
                    Search your PSN library and pick the right title —
                    useful when a fuzzy match picked the wrong game.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <input
                      className="field flex-1"
                      placeholder="Search your PSN library…"
                      value={psnQuery}
                      onChange={(e) => setPsnQuery(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && searchPsn()}
                    />
                    <button
                      type="button"
                      onClick={searchPsn}
                      disabled={psnSearching}
                      className="btn-secondary whitespace-nowrap text-xs"
                    >
                      {psnSearching ? "Searching…" : "Search"}
                    </button>
                  </div>

                  {psnResults && (
                    psnResults.length === 0 ? (
                      <p className="mt-2 text-xs text-mute">
                        No matches on your PSN account for that.
                      </p>
                    ) : (
                      <div className="mt-2 space-y-1">
                        {psnResults.map((r) => {
                          const earned = r.earned.bronze + r.earned.silver + r.earned.gold + r.earned.platinum;
                          const defined = r.defined.bronze + r.defined.silver + r.defined.gold + r.defined.platinum;
                          const busy = psnLinkingId !== null;
                          return (
                            <div
                              key={`${r.npCommunicationId}-${r.npServiceName}`}
                              className="flex items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-ink-soft"
                            >
                              <span className="min-w-0 truncate text-xs text-parchment">
                                {r.name}
                                <span className="text-mute">
                                  {" "}
                                  · {r.platform} · {earned}/{defined} earned
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => linkPsn(r)}
                                disabled={busy}
                                className="btn-primary flex-shrink-0 px-2 py-1 text-[11px]"
                              >
                                {psnLinkingId === r.npCommunicationId ? "Linking…" : "Link"}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}

                  {game.psnNpCommunicationId && (
                    <button
                      type="button"
                      onClick={unlinkPsn}
                      className="mt-3 text-xs text-red-400 hover:underline"
                    >
                      Unlink from PSN
                    </button>
                  )}
                </div>
              )}

              {!game.psnNpCommunicationId ? (
                <p className="mt-2 text-sm text-mute">Not linked to a PSN title yet.</p>
              ) : (
                <>
                  <p className="mt-1 text-xs text-mute">
                    {game.trophies.filter((t) => t.earned).length} of {game.trophies.length} earned
                    {game.trophiesSyncedAt &&
                      ` · synced ${new Date(game.trophiesSyncedAt).toLocaleDateString()}`}
                  </p>

                  {game.trophies.length === 0 ? (
                    <p className="mt-3 text-sm text-mute">
                      No trophies came back for this title — try refreshing.
                    </p>
                  ) : (
                    <div className="mt-3 grid grid-cols-1 gap-2 xl:grid-cols-2 2xl:grid-cols-3">
                      {game.trophies.map((t) => {
                        const key = trophyRevealKey(t);
                        const isHiddenLocked = t.hidden && !t.earned;
                        const concealed = isHiddenLocked && !revealedTrophies.has(key);
                        const revealed = isHiddenLocked && !concealed;
                        return (
                          <div
                            key={t.id}
                            className={`flex items-start gap-2.5 rounded-md border border-ink-line bg-ink-soft px-2.5 py-2 transition sm:gap-3 sm:px-3 ${
                              t.earned ? "" : revealed ? "opacity-85 border-amber/30" : "opacity-55"
                            }`}
                          >
                            <div
                              className={`relative mt-0.5 h-10 w-10 flex-shrink-0 overflow-hidden rounded border-2 bg-ink-softer ${
                                t.earned ? "" : "border-ink-line"
                              }`}
                              style={t.earned ? { borderColor: TROPHY_TIER_COLORS[t.type] } : undefined}
                              title={TROPHY_TIER_LABELS[t.type]}
                            >
                              {t.iconUrl && (
                                // Plain <img>: PSN's trophy-icon hosts vary and
                                // aren't worth maintaining in next.config.
                                <img
                                  src={t.iconUrl}
                                  alt=""
                                  className={`h-full w-full object-cover transition duration-200 ${
                                    concealed ? "scale-110 opacity-40 blur-[5px]" : ""
                                  }`}
                                />
                              )}
                              {concealed && (
                                <span className="absolute inset-0 flex items-center justify-center bg-ink/45 text-mute">
                                  <EyeOff className="h-4 w-4" />
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <p className={`text-sm leading-snug ${concealed ? "text-mute" : "text-parchment"}`}>
                                  {concealed ? "Hidden trophy" : t.name}
                                </p>
                                {revealed && (
                                  <span className="flex-shrink-0 rounded-full bg-amber/15 px-1.5 py-0.5 text-[10px] font-medium text-amber">
                                    Hidden
                                  </span>
                                )}
                                {t.groupId !== "default" && t.groupName && (
                                  <span className="flex-shrink-0 rounded-full bg-ink-softer px-2 py-0.5 text-[10px] font-medium text-mute">
                                    {t.groupName}
                                  </span>
                                )}
                                {revealed && (
                                  <button
                                    type="button"
                                    onClick={() => toggleHiddenReveal(key)}
                                    className="inline-flex items-center gap-1 text-[11px] text-mute transition hover:text-parchment"
                                  >
                                    <EyeOff className="h-3 w-3" />
                                    <span>Hide</span>
                                  </button>
                                )}
                              </div>
                              {concealed ? (
                                <button
                                  type="button"
                                  onClick={() => toggleHiddenReveal(key)}
                                  className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-amber underline-offset-2 hover:underline"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>Show hidden details</span>
                                </button>
                              ) : t.description ? (
                                <p className="mt-0.5 text-xs leading-relaxed text-mute">{t.description}</p>
                              ) : revealed ? (
                                <p className="mt-0.5 text-xs italic text-mute/80">
                                  {trophyLoading
                                    ? "Loading hidden details…"
                                    : "No description provided by PlayStation."}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex-shrink-0 text-right text-[11px] text-mute sm:text-xs">
                              <p>
                                {t.earned
                                  ? t.earnedAt
                                    ? new Date(t.earnedAt).toLocaleDateString()
                                    : "Earned"
                                  : "Locked"}
                              </p>
                              {t.rarityPct != null && <p className="mt-0.5 tabular-nums">{t.rarityPct.toFixed(1)}%</p>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </section>
          );
        })()}

        {/* --- Achievements (Steam, including cross-linked console games) --- */}
        {mightHaveSteamRelease(game.platform) && (() => {
          const hiddenLockedAchievements = game.achievements.filter((a) => !!a.hidden && !a.earned);
          const hiddenAchievementKeys = hiddenLockedAchievements.map(achievementRevealKey);
          const unrevealedAchCount = hiddenAchievementKeys.filter((k) => !revealedTrophies.has(k)).length;
          const anyMissingHiddenDesc = hiddenLockedAchievements.some((a) => !a.description?.trim());
          return (
            <section className="mt-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-bold text-parchment">Achievements</h2>
                <div className="flex flex-wrap items-center gap-2">
                  {hiddenLockedAchievements.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        toggleAllHidden(hiddenAchievementKeys, unrevealedAchCount > 0, {
                          backfillSteam: anyMissingHiddenDesc,
                        })
                      }
                      className="btn-secondary text-xs"
                    >
                      {unrevealedAchCount > 0 ? (
                        <>
                          <Eye className="h-3.5 w-3.5 text-amber" />
                          <span>Reveal hidden ({unrevealedAchCount})</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          <span>Hide spoilers</span>
                        </>
                      )}
                    </button>
                  )}
                  {(game.steamAchievementsAppId || game.steamAppId) && (
                    <button
                      onClick={() => syncAchievements()}
                      disabled={achievementLoading}
                      className="btn-secondary text-xs"
                    >
                      {achievementLoading ? "Syncing…" : "Refresh achievements"}
                    </button>
                  )}
                </div>
              </div>

              {!(game.steamAchievementsAppId || game.steamAppId) ? (
                <p className="mt-2 text-sm text-mute">
                  Not linked to a Steam app yet. Link it from{" "}
                  <Link href="/settings?tab=steam" className="text-amber underline">
                    Settings → Steam
                  </Link>
                  {" "}— works even for a {game.platform} game, cross-referenced to its
                  Steam release.
                </p>
              ) : (
                <>
                  {!game.steamAppId && (
                    <p className="mt-1 text-xs text-mute">
                      Cross-linked to the Steam release. Your progress only shows up
                      here if this Steam account has played it there too.
                    </p>
                  )}
                  <p className="mt-1 text-xs text-mute">
                    {game.achievements.filter((a) => a.earned).length} of{" "}
                    {game.achievements.length} earned
                    {game.steamAchievementsSyncedAt &&
                      ` · synced ${new Date(game.steamAchievementsSyncedAt).toLocaleDateString()}`}
                  </p>

                  {game.achievements.length === 0 ? (
                    <p className="mt-3 text-sm text-mute">
                      This game has no Steam achievements, or none came back — try
                      refreshing.
                    </p>
                  ) : (
                    <div className="mt-3 grid grid-cols-1 gap-2 xl:grid-cols-2 2xl:grid-cols-3">
                      {game.achievements.map((a) => {
                        const icon = a.earned ? a.iconUrl : a.iconGrayUrl ?? a.iconUrl;
                        const key = achievementRevealKey(a);
                        const isHiddenLocked = !!a.hidden && !a.earned;
                        const concealed = isHiddenLocked && !revealedTrophies.has(key);
                        const revealed = isHiddenLocked && !concealed;
                        return (
                          <div
                            key={a.id}
                            className={`flex items-start gap-2.5 rounded-md border border-ink-line bg-ink-soft px-2.5 py-2 transition sm:gap-3 sm:px-3 ${
                              a.earned ? "" : revealed ? "opacity-85 border-amber/30" : "opacity-55"
                            }`}
                          >
                            <div className="relative mt-0.5 h-10 w-10 flex-shrink-0 overflow-hidden rounded bg-ink-softer">
                              {icon && (
                                <img
                                  src={icon}
                                  alt=""
                                  className={`h-full w-full object-cover transition duration-200 ${
                                    concealed ? "scale-110 opacity-40 blur-[5px]" : ""
                                  }`}
                                />
                              )}
                              {concealed && (
                                <span className="absolute inset-0 flex items-center justify-center bg-ink/45 text-mute">
                                  <EyeOff className="h-4 w-4" />
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <p className={`text-sm leading-snug ${concealed ? "text-mute" : "text-parchment"}`}>
                                  {concealed ? "Hidden achievement" : a.name}
                                </p>
                                {revealed && (
                                  <span className="flex-shrink-0 rounded-full bg-amber/15 px-1.5 py-0.5 text-[10px] font-medium text-amber">
                                    Hidden
                                  </span>
                                )}
                                {revealed && (
                                  <button
                                    type="button"
                                    onClick={() => toggleHiddenReveal(key)}
                                    className="inline-flex items-center gap-1 text-[11px] text-mute transition hover:text-parchment"
                                  >
                                    <EyeOff className="h-3 w-3" />
                                    <span>Hide</span>
                                  </button>
                                )}
                              </div>
                              {concealed ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    toggleHiddenReveal(key, {
                                      backfillSteam: !a.description?.trim(),
                                    })
                                  }
                                  className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-amber underline-offset-2 hover:underline"
                                >
                                  <Eye className="h-3 w-3" />
                                  <span>Show hidden details</span>
                                </button>
                              ) : a.description ? (
                                <p className="mt-0.5 text-xs leading-relaxed text-mute">{a.description}</p>
                              ) : revealed ? (
                                <p className="mt-0.5 text-xs italic text-mute/80">
                                  {achievementLoading
                                    ? "Loading hidden details…"
                                    : "No description provided by Steam."}
                                </p>
                              ) : null}
                            </div>
                            <div className="flex-shrink-0 text-right text-[11px] text-mute sm:text-xs">
                              <p>
                                {a.earned
                                  ? a.earnedAt
                                    ? new Date(a.earnedAt).toLocaleDateString()
                                    : "Earned"
                                  : "Locked"}
                              </p>
                              {a.globalPct != null && <p className="mt-0.5 tabular-nums">{a.globalPct.toFixed(1)}%</p>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </section>
          );
        })()}

        {mightHaveRaSupport(game.platform) && (
          <section className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-parchment">RetroAchievements</h2>
              {game.raGameId && (
                <button
                  onClick={syncRetroAchievements}
                  disabled={raLoading}
                  className="btn-secondary text-xs"
                >
                  {raLoading ? "Syncing…" : "Refresh achievements"}
                </button>
              )}
            </div>

            {!game.raGameId ? (
              <p className="mt-2 text-sm text-mute">
                Not linked to a RetroAchievements game yet. Link it from{" "}
                <Link href="/settings?tab=retro" className="text-amber underline">
                  Settings → RetroAchievements
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="mt-1 text-xs text-mute">
                  {game.retroAchievements.filter((a) => a.earned).length} of{" "}
                  {game.retroAchievements.length} earned
                  {game.raSyncedAt && ` · synced ${new Date(game.raSyncedAt).toLocaleDateString()}`}
                </p>

                {game.retroAchievements.length === 0 ? (
                  <p className="mt-3 text-sm text-mute">
                    No achievements came back for this game — try refreshing.
                  </p>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-2 xl:grid-cols-2 2xl:grid-cols-3">
                    {game.retroAchievements.map((a) => (
                      <div
                        key={a.id}
                        className={`flex items-start gap-2.5 rounded-md border border-ink-line bg-ink-soft px-2.5 py-2 sm:gap-3 sm:px-3 ${
                          a.earned ? "" : "opacity-55"
                        }`}
                      >
                        <div className="relative mt-0.5 h-10 w-10 flex-shrink-0 overflow-hidden rounded bg-ink-softer">
                          {a.iconUrl && (
                            // Plain <img>: RA's badge-icon host isn't worth
                            // adding to next.config.
                            <img src={a.iconUrl} alt="" className="h-full w-full object-cover" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm leading-snug text-parchment">{a.name}</p>
                          {a.description && (
                            <p className="mt-0.5 text-xs leading-relaxed text-mute">{a.description}</p>
                          )}
                        </div>
                        <div className="flex-shrink-0 text-right text-[11px] text-mute sm:text-xs">
                          <p>
                            {a.earned
                              ? a.earnedAt
                                ? new Date(a.earnedAt).toLocaleDateString()
                                : "Earned"
                              : "Locked"}
                          </p>
                          <p className="mt-0.5 tabular-nums">
                            {a.points} pt{a.points === 1 ? "" : "s"}
                            {a.earned && a.hardcore ? " · hardcore" : ""}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        <section className="mt-6">
          <label className="label">Notes</label>
          <textarea
            className="field min-h-24"
            defaultValue={game.notes ?? ""}
            onBlur={(e) => patch({ notes: e.target.value })}
          />
        </section>

        {saving && <p className="mt-2 text-xs text-mute">Saving…</p>}

        {/* Mobile-only remove button tucked safely at the bottom */}
        <div className="mt-8 border-t border-ink-line/70 pt-5 md:hidden">
          <button
            type="button"
            onClick={handleDelete}
            className="btn-secondary w-full text-xs text-red-400 hover:border-red-400/50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>{game.wishlist ? "Remove from wishlist" : "Remove from collection"}</span>
          </button>
        </div>
        </div>
      </div>
    </div>
  );
}

function ValueField({
  label,
  value,
  onSave,
}: {
  label: string;
  value: number | null;
  onSave: (v: number | null) => void;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <div className="relative flex items-center">
        <span className="pointer-events-none absolute left-2.5 text-sm text-mute">£</span>
        <input
          type="number"
          step="0.01"
          className="field pl-6 pr-2"
          defaultValue={value ?? ""}
          onBlur={(e) => onSave(e.target.value ? parseFloat(e.target.value) : null)}
        />
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  onSave,
  max,
}: {
  label: string;
  value: number | null;
  onSave: (v: number | null) => void;
  max?: number;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      <input
        type="number"
        step="0.1"
        max={max}
        className="field"
        defaultValue={value ?? ""}
        onBlur={(e) => onSave(e.target.value ? parseFloat(e.target.value) : null)}
      />
    </div>
  );
}
