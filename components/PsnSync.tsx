"use client";

import { useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Search,
  PlugZap,
  ExternalLink,
  RotateCcw,
  Trash2,
  ChevronDown,
  ChevronUp,
  Clock,
} from "lucide-react";
import { PLATFORM_OPTIONS } from "@/lib/platforms";
import { TROPHY_TIER_COLORS } from "@/lib/trophy-colors";
import { useSync } from "@/components/SyncProvider";
import { formatPlaytimeCompact } from "@/components/GameCard";

interface TrophyCounts {
  bronze: number;
  silver: number;
  gold: number;
  platinum: number;
}

interface IgdbHit {
  igdbId: number;
  title: string;
  coverUrl: string | null;
  releaseDate: string | null;
  platforms: string[];
}

interface Proposal {
  npCommunicationId: string;
  npServiceName: "trophy" | "trophy2";
  psnName: string;
  psnPlatform: string;
  mappedPlatform: string;
  iconUrl: string | null;
  progress: number;
  playtimeMinutes: number | null;
  lastPlayedDateTime: string | null;
  defined: TrophyCounts;
  earned: TrophyCounts;
  suggestedGameId: string | null;
}

interface ScanResult {
  proposals: Proposal[];
  games: { id: string; title: string; platform: string }[];
  linkedCount: number;
  totalPsnTitles: number;
}

interface Row extends Proposal {
  choice: string;
  matches: IgdbHit[];
  matchIdx: number;
  platform: string;
  format: "Physical" | "Digital";
  searching: boolean;
}

interface Diagnostic {
  ok: boolean;
  mode: "personal" | "shared";
  onlineId: string;
  accountId: string;
  avatarUrl: string | null;
  trophyLevel: number | null;
  progress: number | null;
  earned: TrophyCounts | null;
  totalTrophies: number | null;
  totalTitles: number | null;
  tokenExpiresAt: string | null;
  privacyWarning: string | null;
}

const NEW = "NEW";

async function searchIgdb(query: string): Promise<IgdbHit[]> {
  try {
    const res = await fetch(`/api/igdb/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data.slice(0, 6) : [];
  } catch {
    return [];
  }
}

function totalOf(c: TrophyCounts): number {
  return c.bronze + c.silver + c.gold + c.platinum;
}

export default function PsnSync({
  enabled,
  onlineId,
  hasNpsso,
  sharedPsnAvailable,
  avatarUrl,
  lastConnectedAt,
  lastError,
  onToggle,
  onSaveOnlineId,
  onSaveNpsso,
  onClearNpsso,
}: {
  enabled: boolean;
  onlineId: string;
  hasNpsso: boolean;
  sharedPsnAvailable: boolean;
  avatarUrl: string | null;
  lastConnectedAt: string | null;
  lastError: string | null;
  onToggle: (v: boolean) => void;
  onSaveOnlineId: (v: string) => void;
  onSaveNpsso: (v: string) => void;
  onClearNpsso: () => void;
}) {
  const { startSync, activeJob } = useSync();
  const [onlineIdInput, setOnlineIdInput] = useState(onlineId);
  const [npssoInput, setNpssoInput] = useState("");
  const [showGuide, setShowGuide] = useState(!hasNpsso && !sharedPsnAvailable);
  const [testing, setTesting] = useState(false);
  const [diagnostic, setDiagnostic] = useState<Diagnostic | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [linkedCount, setLinkedCount] = useState(0);
  const [games, setGames] = useState<{ id: string; title: string; platform: string }[]>([]);
  const [rows, setRows] = useState<Row[]>([]);

  const hasToken = hasNpsso || sharedPsnAvailable;
  const usingShared = !hasNpsso && sharedPsnAvailable;
  const canOperate = enabled && hasToken && (!usingShared || !!onlineIdInput.trim());

  async function testConnection() {
    setTesting(true);
    setMsg(null);
    setDiagnostic(null);
    try {
      const res = await fetch("/api/psn/test", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Connection test failed.");
      setDiagnostic(data);
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setTesting(false);
    }
  }

  async function scan() {
    setBusy(true);
    setMsg(null);
    setRows([]);
    setProgress("Fetching your PlayStation trophy library & playtime…");
    try {
      const res = await fetch("/api/psn/scan", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed");
      const scanResult = data as ScanResult;
      setLinkedCount(scanResult.linkedCount);
      setGames(scanResult.games);

      if (scanResult.proposals.length === 0) {
        setProgress(null);
        setMsg(
          scanResult.linkedCount > 0
            ? `All ${scanResult.totalPsnTitles} PlayStation titles are already linked.`
            : "No PlayStation titles were found on this account."
        );
        return;
      }

      const out: Row[] = [];
      for (let i = 0; i < scanResult.proposals.length; i += 4) {
        setProgress(
          `Matching ${Math.min(i + 4, scanResult.proposals.length)} of ${
            scanResult.proposals.length
          } titles against IGDB…`
        );
        const batch = scanResult.proposals.slice(i, i + 4);
        const results = await Promise.all(batch.map((p) => searchIgdb(p.psnName)));
        batch.forEach((p, j) => {
          const matches = results[j];
          out.push({
            ...p,
            choice: p.suggestedGameId ?? NEW,
            matches,
            matchIdx: matches.length > 0 ? 0 : -1,
            platform: p.mappedPlatform,
            format: "Physical",
            searching: false,
          });
        });
      }
      setRows(out);
      setProgress(null);
      const newCount = out.filter((r) => r.choice === NEW).length;
      setMsg(
        `Found ${out.length} unlinked title${out.length === 1 ? "" : "s"} — ${newCount} new, ${
          out.length - newCount
        } matched to existing games.`
      );
    } catch (e: any) {
      setProgress(null);
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  function patch(id: string, next: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.npCommunicationId === id ? { ...r, ...next } : r)));
  }

  async function research(r: Row) {
    patch(r.npCommunicationId, { searching: true });
    const matches = await searchIgdb(r.psnName);
    patch(r.npCommunicationId, {
      matches,
      matchIdx: matches.length > 0 ? 0 : -1,
      searching: false,
    });
  }

  async function applySelected() {
    const linkRows = rows.filter((r) => r.choice !== "" && r.choice !== NEW);
    const newRows = rows.filter((r) => r.choice === NEW);
    if (linkRows.length === 0 && newRows.length === 0) {
      setMsg("Nothing selected to apply.");
      return;
    }

    setBusy(true);
    setMsg(null);
    try {
      let linked = 0;
      let imported = 0;
      let platinums = 0;
      const errors: { message: string }[] = [];

      if (linkRows.length > 0) {
        const res = await fetch("/api/psn/apply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            links: linkRows.map((r) => ({
              npCommunicationId: r.npCommunicationId,
              npServiceName: r.npServiceName,
              psnName: r.psnName,
              gameId: r.choice,
              playtimeMinutes: r.playtimeMinutes,
              lastPlayedDateTime: r.lastPlayedDateTime,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Link failed.");
        linked = data.linked;
        platinums += data.platinums ?? 0;
        errors.push(...(data.errors ?? []));
      }

      if (newRows.length > 0) {
        const res = await fetch("/api/psn/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            titles: newRows.map((r) => ({
              npCommunicationId: r.npCommunicationId,
              npServiceName: r.npServiceName,
              psnName: r.psnName,
              platform: r.platform,
              format: r.format,
              igdbId: r.matchIdx >= 0 ? r.matches[r.matchIdx]?.igdbId : undefined,
              iconUrl: r.iconUrl,
              playtimeMinutes: r.playtimeMinutes,
              lastPlayedDateTime: r.lastPlayedDateTime,
            })),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Import failed.");
        imported = data.imported;
        platinums += data.platinums ?? 0;
        errors.push(...(data.errors ?? []));
      }

      setRows([]);
      setMsg(
        `Linked ${linked}, imported ${imported} new` +
          (platinums ? ` (${platinums} platinum)` : "") +
          (errors.length ? ` · ${errors.length} failed` : ".")
      );
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function triggerSync(force: boolean) {
    setMsg(null);
    try {
      await startSync({ kind: "psn", force, pullNewGames: false });
    } catch (e: any) {
      setMsg(e.message);
    }
  }

  const selectedCount = rows.filter((r) => r.choice !== "").length;
  const shownAvatar = diagnostic?.avatarUrl ?? avatarUrl;

  return (
    <section className="gv-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {shownAvatar ? (
            <img
              src={shownAvatar}
              alt=""
              className="h-11 w-11 rounded-full border border-ink-line object-cover"
            />
          ) : (
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 font-display text-sm font-bold text-sky-400">
              PSN
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-bold text-parchment">
                PlayStation Network
              </h2>
              {usingShared && (
                <span className="rounded-full border border-teal/40 bg-teal/10 px-2 py-0.5 text-[11px] font-medium text-teal">
                  Shared instance token active
                </span>
              )}
              {hasNpsso && (
                <span className="rounded-full border border-amber/40 bg-amber/10 px-2 py-0.5 text-[11px] font-medium text-amber">
                  Personal OAuth2 active
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm text-mute">
              Auto-refreshed OAuth2 session, delta trophy syncing, DLC groups, and real playtime tracking.
            </p>
          </div>
        </div>
        <Toggle checked={enabled} onChange={onToggle} label="Enable PlayStation sync" />
      </div>

      {/* Diagnostic / Connection Status Panel */}
      {(diagnostic || lastError) && (
        <div
          className={`mt-4 rounded-xl border p-3.5 text-xs ${
            diagnostic?.ok
              ? "border-emerald-500/30 bg-emerald-500/10"
              : "border-amber/40 bg-amber/10"
          }`}
        >
          {diagnostic ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-medium text-parchment">
                  {diagnostic.ok ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber" />
                  )}
                  <span>
                    Connected as <strong>{diagnostic.onlineId}</strong>
                    {diagnostic.trophyLevel ? ` · Level ${diagnostic.trophyLevel}` : ""}
                  </span>
                </div>
                {diagnostic.totalTitles != null && (
                  <span className="text-mute">
                    {diagnostic.totalTitles.toLocaleString()} trophy lists detected
                  </span>
                )}
              </div>

              {diagnostic.earned && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {(["platinum", "gold", "silver", "bronze"] as const).map((t) => (
                    <span key={t} className="inline-flex items-center gap-1.5 text-parchment">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: TROPHY_TIER_COLORS[t] }}
                      />
                      <strong className="tabular-nums">{diagnostic.earned![t]}</strong>
                      <span className="capitalize text-mute">{t}</span>
                    </span>
                  ))}
                </div>
              )}

              {diagnostic.privacyWarning && (
                <p className="text-amber">{diagnostic.privacyWarning}</p>
              )}
            </div>
          ) : (
            <div className="flex items-start gap-2 text-amber">
              <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <span>{lastError}</span>
            </div>
          )}
        </div>
      )}

      {/* Credential fields */}
      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="label">PSN Online ID</label>
          <input
            className="field"
            placeholder="YourPSNUsername"
            value={onlineIdInput}
            onChange={(e) => setOnlineIdInput(e.target.value)}
            onBlur={() => {
              if (onlineIdInput.trim() !== onlineId) onSaveOnlineId(onlineIdInput.trim());
            }}
          />
          <p className="mt-1 text-[11px] text-mute">
            {usingShared
              ? "Required — GameVault uses the site's shared PSN connection to read your public trophy list."
              : "Leave blank to default to the owner of your NPSSO token."}
          </p>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium tracking-wide text-mute">
              Personal NPSSO token {usingShared ? "(optional override)" : ""}
            </label>
            {hasNpsso && (
              <button
                type="button"
                onClick={onClearNpsso}
                className="inline-flex items-center gap-1 text-[11px] text-red-400 hover:underline"
              >
                <Trash2 className="h-3 w-3" />
                Remove
              </button>
            )}
          </div>
          <input
            type="password"
            className="field"
            placeholder={hasNpsso ? "•••••••••••••••• (saved & auto-refreshing)" : "Paste 64-char NPSSO token"}
            value={npssoInput}
            onChange={(e) => setNpssoInput(e.target.value)}
            onBlur={() => {
              if (npssoInput.trim()) {
                onSaveNpsso(npssoInput.trim());
                setNpssoInput("");
              }
            }}
          />
          {lastConnectedAt && !lastError && (
            <p className="mt-1 text-[11px] text-mute">
              Last verified {new Date(lastConnectedAt).toLocaleString()}
            </p>
          )}
        </div>
      </div>

      {/* Collapsible guided NPSSO setup */}
      {!usingShared && (
        <div className="mt-4 rounded-xl border border-ink-line/70 bg-ink-softer/40 px-3.5 py-2.5">
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="flex w-full items-center justify-between text-xs font-medium text-parchment"
          >
            <span>How to get your PlayStation NPSSO token (takes 30 seconds)</span>
            {showGuide ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {showGuide && (
            <ol className="mt-2.5 list-decimal space-y-1.5 pl-4 text-xs text-mute">
              <li>
                Sign in to{" "}
                <a
                  href="https://www.playstation.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-amber hover:underline"
                >
                  playstation.com <ExternalLink className="h-3 w-3" />
                </a>{" "}
                in this browser.
              </li>
              <li>
                Open{" "}
                <a
                  href="https://ca.account.sony.com/api/v1/ssocookie"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-amber hover:underline"
                >
                  ca.account.sony.com/api/v1/ssocookie <ExternalLink className="h-3 w-3" />
                </a>{" "}
                and copy the 64-character value next to <code>&quot;npsso&quot;</code>.
              </li>
              <li>
                Paste it above and click <strong>Test connection</strong>. GameVault automatically caches and
                refreshes OAuth2 tokens so it stays connected smoothly for ~2 months.
              </li>
            </ol>
          )}
        </div>
      )}

      {/* Action buttons */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={testConnection}
          disabled={testing || !canOperate}
          className="btn-primary text-xs"
        >
          <PlugZap className={`h-3.5 w-3.5 ${testing ? "animate-pulse" : ""}`} />
          {testing ? "Testing…" : "Test connection"}
        </button>

        <button
          type="button"
          onClick={scan}
          disabled={busy || !canOperate}
          className="btn-secondary text-xs"
        >
          <Search className="h-3.5 w-3.5" />
          {busy ? "Scanning…" : "Scan PSN library"}
        </button>

        <button
          type="button"
          onClick={() => triggerSync(false)}
          disabled={!!activeJob || !canOperate}
          className="btn-secondary text-xs"
          title="Fast delta sync — only fetches full trophy lists for titles whose progress changed"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${activeJob?.kind === "psn" ? "animate-spin text-amber" : ""}`} />
          Quick sync trophies
        </button>

        <button
          type="button"
          onClick={() => triggerSync(true)}
          disabled={!!activeJob || !canOperate}
          className="btn-ghost text-xs"
          title="Re-fetch every linked PlayStation game's trophies"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Force full resync
        </button>
      </div>

      {(progress || msg) && (
        <p className="mt-3 text-xs text-amber">{progress ?? msg}</p>
      )}

      {/* Scan results review table */}
      {rows.length > 0 && (
        <div className="mt-5 space-y-2.5 border-t border-ink-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-mute">
              <strong className="text-parchment">{selectedCount}</strong> of {rows.length} selected ·{" "}
              {linkedCount} already linked
            </p>
            <button
              type="button"
              onClick={applySelected}
              disabled={busy || selectedCount === 0}
              className="btn-primary text-xs"
            >
              {busy ? "Applying…" : `Link & import ${selectedCount}`}
            </button>
          </div>

          <div className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
            {rows.map((r) => {
              const playtime = formatPlaytimeCompact(r.playtimeMinutes);
              return (
                <div
                  key={r.npCommunicationId}
                  className="rounded-xl border border-ink-line bg-ink-softer/50 p-3"
                >
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      {r.iconUrl && (
                        <img
                          src={r.iconUrl}
                          alt=""
                          className="h-10 w-10 flex-shrink-0 rounded-md object-cover"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-parchment">{r.psnName}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-mute">
                          <span>{r.psnPlatform}</span>
                          <span>·</span>
                          <span>
                            {totalOf(r.earned)}/{totalOf(r.defined)} ({r.progress}%)
                          </span>
                          {playtime && (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-0.5">
                                <Clock className="h-3 w-3" />
                                {playtime}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <select
                      className="field text-xs sm:w-64"
                      value={r.choice}
                      onChange={(e) => patch(r.npCommunicationId, { choice: e.target.value })}
                    >
                      <option value="">— Skip —</option>
                      <option value={NEW}>+ Add as new game</option>
                      {games.map((g) => (
                        <option key={g.id} value={g.id}>
                          Link to: {g.title} ({g.platform})
                        </option>
                      ))}
                    </select>
                  </div>

                  {r.choice === NEW && (
                    <div className="mt-2.5 grid grid-cols-1 gap-2 border-t border-ink-line/60 pt-2.5 sm:grid-cols-[1fr_9rem_7.5rem]">
                      <div>
                        <select
                          className="field text-xs"
                          value={r.matchIdx}
                          onChange={(e) =>
                            patch(r.npCommunicationId, { matchIdx: Number(e.target.value) })
                          }
                        >
                          {r.matches.map((m, i) => (
                            <option key={m.igdbId} value={i}>
                              IGDB: {m.title}
                              {m.releaseDate ? ` (${m.releaseDate.slice(0, 4)})` : ""}
                            </option>
                          ))}
                          <option value={-1}>Use PSN title &amp; icon (no IGDB)</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => research(r)}
                          disabled={r.searching}
                          className="mt-1 text-[11px] text-amber hover:underline disabled:opacity-50"
                        >
                          {r.searching ? "Searching IGDB…" : "Re-search IGDB"}
                        </button>
                      </div>
                      <select
                        className="field text-xs"
                        value={r.platform}
                        onChange={(e) => patch(r.npCommunicationId, { platform: e.target.value })}
                      >
                        {PLATFORM_OPTIONS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                      <select
                        className="field text-xs"
                        value={r.format}
                        onChange={(e) =>
                          patch(r.npCommunicationId, {
                            format: e.target.value as "Physical" | "Digital",
                          })
                        }
                      >
                        <option>Physical</option>
                        <option>Digital</option>
                      </select>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`h-6 w-11 flex-shrink-0 rounded-full transition ${
        checked ? "bg-amber" : "bg-ink-line"
      }`}
    >
      <span
        className={`block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow transition ${
          checked ? "translate-x-[22px]" : ""
        }`}
      />
    </button>
  );
}
