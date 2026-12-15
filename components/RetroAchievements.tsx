"use client";

import { useState } from "react";
import { Search, RefreshCw, ExternalLink } from "lucide-react";
import { useSync } from "@/components/SyncProvider";

interface RaMatch {
  id: number;
  title: string;
  iconUrl: string | null;
  exact: boolean;
}

interface Proposal {
  gameId: string;
  title: string;
  platform: string;
  matches: RaMatch[];
}

interface ScanResult {
  proposals: Proposal[];
  noConsole: number;
}

export default function RetroAchievements({
  enabled,
  username,
  hasApiKey,
  onToggle,
  onSaveUsername,
  onSaveApiKey,
}: {
  enabled: boolean;
  username: string;
  hasApiKey: boolean;
  onToggle: (v: boolean) => void;
  onSaveUsername: (v: string) => void;
  onSaveApiKey: (v: string) => void;
}) {
  const { startSync, activeJob } = useSync();
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [choices, setChoices] = useState<Record<string, number | "">>({});

  const canRun = enabled && !!username && hasApiKey;

  async function findMatches() {
    setBusy(true);
    setMsg(null);
    setScan(null);
    try {
      const res = await fetch("/api/retroachievements/scan", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed.");
      const result = data as ScanResult;
      setScan(result);
      const seeded: Record<string, number | ""> = {};
      for (const p of result.proposals) {
        seeded[p.gameId] = p.matches.find((m) => m.exact)?.id ?? "";
      }
      setChoices(seeded);
      setMsg(
        result.proposals.length === 0
          ? "No RetroAchievements matches found for unlinked classic titles."
          : `Found possible matches for ${result.proposals.length} game${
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
      .map((p) => ({ gameId: p.gameId, raGameId: choices[p.gameId] as number }));
    if (links.length === 0) {
      setMsg("Nothing selected to link.");
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/retroachievements/apply", {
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
      await startSync({ kind: "retroachievements", force: true });
    } catch (e: any) {
      setMsg(e.message);
    }
  }

  return (
    <section className="gv-surface p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-parchment">RetroAchievements</h2>
          <p className="mt-1 text-sm text-mute">
            Track classic console achievements (SNES, NES, PS1, PS2, GBA, Dreamcast, and more).
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Enable RetroAchievements"
          onClick={() => onToggle(!enabled)}
          className={`h-6 w-11 flex-shrink-0 rounded-full transition ${
            enabled ? "bg-amber" : "bg-ink-line"
          }`}
        >
          <span
            className={`block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow transition ${
              enabled ? "translate-x-[22px]" : ""
            }`}
          />
        </button>
      </div>

      <p className="mt-2 text-xs text-mute">
        Get your personal Web API key from{" "}
        <a
          className="inline-flex items-center gap-0.5 text-amber hover:underline"
          href="https://retroachievements.org/settings"
          target="_blank"
          rel="noopener noreferrer"
        >
          retroachievements.org/settings <ExternalLink className="h-3 w-3" />
        </a>
        .
      </p>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="label">RA Username</label>
          <input
            className="field"
            defaultValue={username}
            onBlur={(e) => onSaveUsername(e.target.value)}
          />
        </div>
        <div>
          <label className="label">
            Web API key {hasApiKey && <span className="text-mute">(saved)</span>}
          </label>
          <input
            type="password"
            className="field"
            placeholder={hasApiKey ? "••••••••" : ""}
            value={apiKeyInput}
            onChange={(e) => setApiKeyInput(e.target.value)}
            onBlur={() => {
              if (apiKeyInput) {
                onSaveApiKey(apiKeyInput);
                setApiKeyInput("");
              }
            }}
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={findMatches}
          disabled={busy || !canRun}
          className="btn-secondary text-xs"
        >
          <Search className="h-3.5 w-3.5" />
          {busy ? "Searching…" : "Find matches"}
        </button>
        <button
          type="button"
          onClick={syncAll}
          disabled={!!activeJob || !canRun}
          className="btn-secondary text-xs"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${
              activeJob?.kind === "retroachievements" ? "animate-spin text-amber" : ""
            }`}
          />
          Sync achievements
        </button>
      </div>

      {msg && <p className="mt-3 text-xs text-amber">{msg}</p>}

      {scan && scan.proposals.length > 0 && (
        <div className="mt-4 space-y-2 border-t border-ink-line pt-4">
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
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </div>
          ))}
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
