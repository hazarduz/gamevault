"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RefreshCw, Trophy, Clock, Sparkles } from "lucide-react";
import type { PsnStats, SteamStats } from "@/lib/platform-stats";
import { TROPHY_TIER_COLORS } from "@/lib/trophy-colors";
import { useSync } from "@/components/SyncProvider";

export default function PlatformStatsBanner(
  props: { kind: "psn"; psn: PsnStats } | { kind: "steam"; steam: SteamStats }
) {
  const router = useRouter();
  const { startSync, activeJob } = useSync();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function handleRefresh() {
    setBusy(true);
    setNote(null);
    try {
      if (props.kind === "psn") {
        const res = await fetch("/api/psn/summary", { method: "POST" });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Refresh failed.");
        router.refresh();
      } else {
        await startSync({ kind: "steam", force: false });
      }
    } catch (e: any) {
      setNote(e.message);
    } finally {
      setBusy(false);
    }
  }

  const steamPct =
    props.kind === "steam" && props.steam.available > 0
      ? Math.round((props.steam.unlocked / props.steam.available) * 100)
      : 0;

  return (
    <div className="gv-surface mb-5 px-4 py-3.5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 text-sm">
        {props.kind === "psn" ? (
          <>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber/15 font-display text-sm font-bold text-amber">
                {props.psn.trophyLevel}
              </span>
              <div className="leading-tight">
                <p className="text-xs font-medium text-parchment">PSN Trophy Level</p>
                <div className="mt-1 flex items-center gap-1.5">
                  <div className="h-1 w-16 overflow-hidden rounded-full bg-ink-softer">
                    <div
                      className="h-full rounded-full bg-amber"
                      style={{ width: `${Math.min(100, props.psn.progress)}%` }}
                    />
                  </div>
                  <span className="tabular-nums text-[10px] text-mute">
                    {props.psn.progress}%
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {(["platinum", "gold", "silver", "bronze"] as const).map((t) => (
                <span key={t} className="inline-flex items-center gap-1.5 text-parchment">
                  <span
                    className="inline-block h-2.5 w-2.5 flex-shrink-0 rounded-full"
                    style={{ backgroundColor: TROPHY_TIER_COLORS[t] }}
                  />
                  <span className="font-display font-bold tabular-nums">
                    {props.psn[t].toLocaleString()}
                  </span>
                  <span className="text-xs capitalize text-mute">{t}</span>
                </span>
              ))}
            </div>

            <span className="text-xs text-mute">
              <span className="font-semibold tabular-nums text-parchment">
                {props.psn.total.toLocaleString()}
              </span>{" "}
              total trophies
            </span>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber" />
              <span className="text-parchment">
                <span className="font-display font-bold tabular-nums">
                  {props.steam.unlocked.toLocaleString()}
                </span>
                <span className="text-mute">
                  {" "}
                  / {props.steam.available.toLocaleString()} achievements ({steamPct}%)
                </span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-parchment">
              <Sparkles className="h-3.5 w-3.5 text-amber" />
              <span className="font-display font-bold tabular-nums">
                {props.steam.perfectGames}
              </span>
              <span className="text-xs text-mute">
                {props.steam.perfectGames === 1 ? "perfect game" : "perfect games"}
              </span>
            </div>

            {props.steam.totalPlaytimeHours > 0 && (
              <div className="flex items-center gap-1.5 text-parchment">
                <Clock className="h-3.5 w-3.5 text-teal" />
                <span className="font-display font-bold tabular-nums">
                  {props.steam.totalPlaytimeHours.toLocaleString()}h
                </span>
                <span className="text-xs text-mute">logged</span>
              </div>
            )}

            <span className="text-xs text-mute">
              {props.steam.gamesTracked}/{props.steam.pcGames} PC games tracked
            </span>
          </>
        )}

        <button
          type="button"
          onClick={handleRefresh}
          disabled={busy || (props.kind === "steam" && !!activeJob)}
          className="btn-ghost ml-auto h-8 px-2.5 text-xs"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${
              busy || (props.kind === "steam" && !!activeJob) ? "animate-spin text-amber" : ""
            }`}
          />
          <span>{busy ? "Refreshing…" : "Refresh"}</span>
        </button>
      </div>

      {(note || (props.kind === "psn" && props.psn.stale)) && (
        <p className="mt-2 text-xs text-amber">
          {note ??
            "Showing cached totals — Sony didn't respond to the refresh. Check your PSN connection in Settings."}
        </p>
      )}
    </div>
  );
}
