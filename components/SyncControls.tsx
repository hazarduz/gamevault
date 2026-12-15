"use client";

import { useEffect, useRef, useState } from "react";
import { RefreshCw, ChevronDown, Zap, Layers, RotateCcw } from "lucide-react";
import { useSync } from "@/components/SyncProvider";

export default function SyncControls({ pageGameIds }: { pageGameIds: string[] }) {
  const { activeJob, starting, startSync } = useSync();
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const busy = starting || !!activeJob;

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  async function trigger(payload: Parameters<typeof startSync>[0]) {
    setMenuOpen(false);
    setError(null);
    try {
      await startSync(payload);
    } catch (e: any) {
      setError(e?.message || "Sync failed.");
    }
  }

  return (
    <div ref={ref} className="relative flex flex-col items-end">
      <div className="inline-flex rounded-lg shadow-sm">
        <button
          type="button"
          onClick={() => trigger({ kind: "full", pullNewGames: true, force: false })}
          disabled={busy}
          className="btn-secondary h-9 rounded-r-none border-r-0 px-3 text-xs"
          title="Quick delta sync: pull newly played Steam/PSN games, update playtimes, and refresh changed achievements/trophies"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin text-amber" : ""}`} />
          <span>{busy ? "Syncing…" : "Sync"}</span>
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          disabled={busy}
          aria-label="More sync options"
          className="btn-secondary h-9 rounded-l-none px-2 text-xs"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>

      {menuOpen && (
        <div className="absolute right-0 top-full z-30 mt-2 w-60 rounded-card border border-ink-line bg-ink-soft p-1.5 shadow-card-hover">
          <button
            type="button"
            onClick={() => trigger({ kind: "full", pullNewGames: true, force: false })}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-ink-softer"
          >
            <Zap className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber" />
            <div>
              <p className="text-xs font-medium text-parchment">Quick delta sync</p>
              <p className="text-[11px] text-mute">
                Imports new games &amp; refreshes only changed titles
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() =>
              pageGameIds.length > 0 &&
              trigger({ kind: "games", gameIds: pageGameIds, force: true })
            }
            disabled={pageGameIds.length === 0}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-ink-softer disabled:opacity-40"
          >
            <Layers className="mt-0.5 h-4 w-4 flex-shrink-0 text-teal" />
            <div>
              <p className="text-xs font-medium text-parchment">Refresh this page</p>
              <p className="text-[11px] text-mute">
                Force-sync the {pageGameIds.length} games currently visible
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => trigger({ kind: "full", pullNewGames: true, force: true })}
            className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-ink-softer"
          >
            <RotateCcw className="mt-0.5 h-4 w-4 flex-shrink-0 text-mute" />
            <div>
              <p className="text-xs font-medium text-parchment">Full force resync</p>
              <p className="text-[11px] text-mute">
                Re-fetches every linked PSN, Steam &amp; RA game
              </p>
            </div>
          </button>
        </div>
      )}

      {error && <p className="mt-1 text-right text-[11px] text-red-400">{error}</p>}
    </div>
  );
}
