"use client";

import { useState } from "react";
import { Search, RefreshCw } from "lucide-react";
import { useSync } from "@/components/SyncProvider";

interface SteamAppMatch {
  appid: number;
  name: string;
  exact: boolean;
}

interface Proposal {
  gameId: string;
  title: string;
  platform: string;
  matches: SteamAppMatch[];
}

interface ScanResult {
  proposals: Proposal[];
  autoLinkable: number;
}

export default function SteamAchievements({
  hasSteamId,
  available,
}: {
  hasSteamId: boolean;
  available: boolean;
}) {
  const { startSync, activeJob } = useSync();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [choices, setChoices] = useState<Record<string, number | "">>({});

  const canRun = available && hasSteamId;

  async function findMatches() {
    setBusy(true);
    setMsg(null);
    setScan(null);
    try {
      const res = await fetch("/api/steam/achievements/scan", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed.");
      const result = data as ScanResult;
      setScan(result);
      const seeded: Record<string, number | ""> = {};
      for (const p of result.proposals) {
        seeded[p.gameId] = p.matches.find((m) => m.exact)?.appid ?? "";
      }
      setChoices(seeded);
      setMsg(
        result.proposals.length === 0
          ? "No unlinked cross-platform Steam matches found."
          : `Found possible Steam matches for ${result.proposals.length} game${
              result.proposals.length === 1 ? "" : "s"
            }.`
      );
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function applyMatches() {
    if (!scan) return;
    const links = scan.proposals
      .filter((p) => choices[p.gameId] !== "" && choices[p.gameId] != null)
      .map((p) => ({ gameId: p.gameId, appId: choices[p.gameId] as number }));
    if (links.length === 0) {
      setMsg("Nothing selected to link.");
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/steam/achievements/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ links }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Apply failed.");
      setScan(null);
      setChoices({});
      setMsg(
        `Linked and synced ${data.linked} game${data.linked === 1 ? "" : "s"}` +
          (data.errors?.length ? ` · ${data.errors.length} failed.` : ".")
      );
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function syncAll() {
    setMsg(null);
    try {
      await startSync({ kind: "steam", force: false });
    } catch (e: any) {
      setMsg(e.message);
    }
  }

  return (
    <section className="gv-surface p-5 sm:p-6">
      <h2 className="font-display text-lg font-bold text-parchment">
        Cross-Platform Steam Achievements
      </h2>
      <p className="mt-1 text-sm text-mute">
        Match non-Steam console games in your collection to their Steam release to pull reference
        achievement lists and global rarity percentages. Games imported directly from Steam link automatically.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={findMatches}
          disabled={busy || !canRun}
          className="btn-secondary text-xs"
        >
          <Search className="h-3.5 w-3.5" />
          {busy ? "Searching Steam catalog…" : "Find cross-platform matches"}
        </button>
        <button
          type="button"
          onClick={syncAll}
          disabled={!!activeJob || !canRun}
          className="btn-secondary text-xs"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${activeJob?.kind === "steam" ? "animate-spin text-amber" : ""}`}
          />
          Sync all Steam achievements
        </button>
      </div>

      {msg && <p className="mt-3 text-xs text-amber">{msg}</p>}

      {scan && scan.proposals.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-ink-line pt-4">
          {scan.autoLinkable > 0 && (
            <p className="text-xs text-mute">
              {scan.autoLinkable} Steam-imported game{scan.autoLinkable === 1 ? "" : "s"} will sync
              automatically when you run Sync.
            </p>
          )}
          <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
            {scan.proposals.map((p) => (
              <div
                key={p.gameId}
                className="grid grid-cols-1 gap-1.5 rounded-lg border border-ink-line/70 bg-ink-softer/40 p-2.5 sm:grid-cols-[1fr_1fr] sm:items-center sm:gap-3"
              >
                <span className="truncate text-sm text-parchment">
                  {p.title}
                  <span className="text-xs text-mute"> · {p.platform}</span>
                </span>
                <select
                  className="field text-xs"
                  value={choices[p.gameId] ?? ""}
                  onChange={(e) =>
                    setChoices((c) => ({
                      ...c,
                      [p.gameId]: e.target.value ? Number(e.target.value) : "",
                    }))
                  }
                >
                  <option value="">— Skip —</option>
                  {p.matches.map((m) => (
                    <option key={m.appid} value={m.appid}>
                      {m.name} ({m.appid})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="pt-2">
            <button type="button" onClick={applyMatches} disabled={busy} className="btn-primary text-xs">
              Link &amp; sync selected
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
