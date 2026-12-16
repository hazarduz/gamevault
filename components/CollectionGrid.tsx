"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, Image as ImageIcon, Trash2, CheckSquare, X, Cloud, Disc3 } from "lucide-react";
import GameCard from "@/components/GameCard";
import GameListRow from "@/components/GameListRow";
import { useSync } from "@/components/SyncProvider";
import type { ScoreBand } from "@/lib/score-badge";
import type { PlayStatus } from "@/lib/play-status";
import type { ViewMode } from "@/lib/view-mode";

export interface CollectionCard {
  id: string;
  title: string;
  platform: string;
  coverUrl: string | null;
  valueCibGbp: number | null;
  valueLooseGbp: number | null;
  score: number | null;
  playStatus: string;
  format: string;
  playtimeMinutes?: number | null;
  trophies: { earned: number; total: number; source?: "psn" | "steam" | "ra" } | null;
  hltbMainHours: number | null;
  hltbCompletionistHours: number | null;
}

interface Prefs {
  scoreBadgeEnabled: boolean;
  scoreBands: ScoreBand[];
  statusBadgeEnabled: boolean;
  statusColors: Record<PlayStatus, string>;
  dimCompleted: boolean;
  dimPlayedPreviously: boolean;
  dimStrength: number;
}

export default function CollectionGrid({
  games,
  prefs,
  view,
  hasSteamGridDb = false,
}: {
  games: CollectionCard[];
  prefs: Prefs;
  view: ViewMode;
  hasSteamGridDb?: boolean;
}) {
  const router = useRouter();
  const { startSync, activeJob } = useSync();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [findingArt, setFindingArt] = useState(false);
  const [updatingFormat, setUpdatingFormat] = useState<"Digital" | "Physical" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const selectionActive = selected.size > 0;

  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev;
      const onScreen = new Set(games.map((g) => g.id));
      const next = new Set([...prev].filter((id) => onScreen.has(id)));
      return next.size === prev.size ? prev : next;
    });
    setAnchor(null);
  }, [games]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelected(new Set());
        setAnchor(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggle = useCallback(
    (index: number, shiftKey: boolean) => {
      setNotice(null);
      if (shiftKey && anchor !== null) {
        const [lo, hi] = anchor <= index ? [anchor, index] : [index, anchor];
        const range = games.slice(lo, hi + 1).map((g) => g.id);
        setSelected((prev) => {
          const next = new Set(prev);
          range.forEach((id) => next.add(id));
          return next;
        });
      } else {
        const id = games[index].id;
        setSelected((prev) => {
          const next = new Set(prev);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        });
        setAnchor(index);
      }
    },
    [anchor, games]
  );

  function clear() {
    setSelected(new Set());
    setAnchor(null);
  }

  function selectAll() {
    setNotice(null);
    setSelected(new Set(games.map((g) => g.id)));
  }

  async function syncSelected() {
    const ids = [...selected];
    if (ids.length === 0) return;
    setNotice(null);
    try {
      await startSync({ kind: "games", gameIds: ids, force: true });
      clear();
    } catch (e: any) {
      setNotice(e.message);
    }
  }

  async function findArtForSelected() {
    const ids = [...selected];
    if (ids.length === 0) return;
    setFindingArt(true);
    setNotice(null);
    try {
      const res = await fetch("/api/games/bulk-steamgriddb", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "SteamGridDB search failed.");
      const parts = [`Applied art for ${data.applied}`];
      if (data.notFound) parts.push(`${data.notFound} had no match`);
      if (data.errors?.length) parts.push(`${data.errors.length} errors`);
      setNotice(parts.join(" · "));
      router.refresh();
    } catch (e: any) {
      setNotice(e.message);
    } finally {
      setFindingArt(false);
    }
  }

  async function setFormatForSelected(format: "Digital" | "Physical") {
    const ids = [...selected];
    if (ids.length === 0) return;
    setUpdatingFormat(format);
    setNotice(null);
    try {
      const res = await fetch("/api/games/bulk-format", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, format }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to update media type.");
      const updated = Number(data.updated ?? 0);
      const skipped = Number(data.skippedDigitalOnly ?? 0);
      if (updated === 0 && skipped > 0) {
        setNotice(
          `No games changed · ${skipped} PC ${skipped === 1 ? "game stays" : "games stay"} Digital`
        );
      } else {
        const parts = [
          `Marked ${updated} ${updated === 1 ? "game" : "games"} as ${format}`,
        ];
        if (skipped > 0) {
          parts.push(
            `${skipped} PC ${skipped === 1 ? "game stayed" : "games stayed"} Digital`
          );
        }
        setNotice(parts.join(" · "));
      }
      clear();
      router.refresh();
    } catch (e: any) {
      setNotice(e.message);
    } finally {
      setUpdatingFormat(null);
    }
  }

  async function removeSelected() {
    const ids = [...selected];
    if (ids.length === 0) return;
    const what = ids.length === 1 ? "this game" : `these ${ids.length} games`;
    if (
      !confirm(
        `Remove ${what} from your collection? This permanently deletes ${
          ids.length === 1 ? "it" : "them"
        } and can't be undone.`
      )
    )
      return;

    setBusy(true);
    try {
      const res = await fetch("/api/games/bulk-delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Delete failed.");
      clear();
      router.refresh();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  }

  const actionsDisabled = busy || findingArt || updatingFormat !== null;

  return (
    <>
      {selectionActive && (
        <div className="sticky top-[62px] z-20 mb-4 flex flex-wrap items-center gap-2 rounded-card border border-amber/40 bg-ink-soft/95 px-3 py-2.5 shadow-card-hover backdrop-blur-md sm:px-3.5 md:top-3">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 font-display text-sm font-semibold text-parchment">
              <span className="flex h-5 min-w-[1.25rem] items-center justify-center rounded-full bg-amber px-1.5 text-xs font-bold text-black">
                {selected.size}
              </span>
              selected
            </span>
            {selected.size < games.length && (
              <button type="button" onClick={selectAll} className="btn-ghost h-8 px-2 text-xs">
                <CheckSquare className="h-3.5 w-3.5" />
                All ({games.length})
              </button>
            )}
            <button type="button" onClick={clear} className="btn-ghost h-8 px-2 text-xs">
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto sm:gap-2">
            <div
              className="inline-flex h-8 items-center overflow-hidden rounded-lg border border-ink-line bg-ink-raised"
              role="group"
              aria-label="Set media type for selected games"
            >
              <button
                type="button"
                onClick={() => setFormatForSelected("Digital")}
                disabled={actionsDisabled}
                className="inline-flex h-full items-center gap-1.5 px-2.5 text-xs font-medium text-parchment transition-colors hover:bg-ink-soft hover:text-amber disabled:opacity-50"
                title="Mark selected games as Digital"
              >
                <Cloud className="h-3.5 w-3.5" />
                <span>{updatingFormat === "Digital" ? "Saving…" : "Digital"}</span>
              </button>
              <span className="h-4 w-px bg-ink-line" aria-hidden="true" />
              <button
                type="button"
                onClick={() => setFormatForSelected("Physical")}
                disabled={actionsDisabled}
                className="inline-flex h-full items-center gap-1.5 px-2.5 text-xs font-medium text-parchment transition-colors hover:bg-ink-soft hover:text-amber disabled:opacity-50"
                title="Mark selected games as Physical (PC games stay Digital)"
              >
                <Disc3 className="h-3.5 w-3.5" />
                <span>{updatingFormat === "Physical" ? "Saving…" : "Physical"}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={syncSelected}
              disabled={actionsDisabled || !!activeJob}
              className="btn-secondary h-8 px-2.5 text-xs sm:px-3"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${activeJob ? "animate-spin" : ""}`} />
              <span>
                Sync<span className="hidden sm:inline"> trophies/achievements</span>
              </span>
            </button>

            {hasSteamGridDb && (
              <button
                type="button"
                onClick={findArtForSelected}
                disabled={actionsDisabled}
                className="btn-secondary h-8 px-2.5 text-xs sm:px-3"
                title="Applies the top SteamGridDB cover match for each selected game"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {findingArt ? "Searching…" : "Find art"}
              </button>
            )}

            <button
              type="button"
              onClick={removeSelected}
              disabled={actionsDisabled}
              className="btn-secondary h-8 px-2.5 text-xs text-red-400 hover:border-red-400/50 sm:px-3"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {busy ? "Removing…" : "Remove"}
            </button>
          </div>

          {notice && <p className="w-full text-xs text-amber">{notice}</p>}
        </div>
      )}

      {!selectionActive && notice && (
        <div className="mb-4 flex items-center justify-between gap-2 rounded-card border border-amber/30 bg-ink-soft px-3.5 py-2 text-xs text-amber">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-mute transition-colors hover:text-parchment"
            aria-label="Dismiss notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {view === "list" ? (
        <div className="gv-surface divide-y divide-ink-line/70 overflow-hidden">
          {games.map((g, i) => (
            <GameListRow
              key={g.id}
              id={g.id}
              title={g.title}
              platform={g.platform}
              coverUrl={g.coverUrl}
              valueCibGbp={g.valueCibGbp}
              valueLooseGbp={g.valueLooseGbp}
              format={g.format}
              playtimeMinutes={g.playtimeMinutes}
              trophies={g.trophies}
              hltbMainHours={g.hltbMainHours}
              hltbCompletionistHours={g.hltbCompletionistHours}
              selected={selected.has(g.id)}
              selectionActive={selectionActive}
              onToggleSelect={(shiftKey) => toggle(i, shiftKey)}
            />
          ))}
        </div>
      ) : (
        <div className={view === "small" ? "gv-grid-small" : "gv-grid-large"}>
          {games.map((g, i) => (
            <GameCard
              key={g.id}
              id={g.id}
              title={g.title}
              platform={g.platform}
              coverUrl={g.coverUrl}
              valueCibGbp={g.valueCibGbp}
              valueLooseGbp={g.valueLooseGbp}
              score={g.score}
              scoreBadgeEnabled={prefs.scoreBadgeEnabled}
              scoreBands={prefs.scoreBands}
              playStatus={g.playStatus}
              statusBadgeEnabled={prefs.statusBadgeEnabled}
              statusColors={prefs.statusColors}
              dimCompleted={prefs.dimCompleted}
              dimPlayedPreviously={prefs.dimPlayedPreviously}
              dimStrength={prefs.dimStrength}
              format={g.format}
              playtimeMinutes={g.playtimeMinutes}
              trophies={g.trophies}
              compact={view === "small"}
              selectable
              selected={selected.has(g.id)}
              selectionActive={selectionActive}
              onToggleSelect={(shiftKey) => toggle(i, shiftKey)}
            />
          ))}
        </div>
      )}
    </>
  );
}
