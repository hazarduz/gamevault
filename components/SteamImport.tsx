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
  LogIn,
  Clock,
  X,
} from "lucide-react";
import { PLATFORM_OPTIONS, pickPreferredPlatform } from "@/lib/platforms";
import { useSync } from "@/components/SyncProvider";
import { formatPlaytimeCompact } from "@/components/GameCard";

interface IgdbHit {
  igdbId: number;
  title: string;
  coverUrl: string | null;
  releaseDate: string | null;
  platforms: string[];
}

interface SteamGame {
  steamAppId: number;
  name: string;
  playtimeMinutes: number;
  playtime2WeeksMinutes: number | null;
  lastPlayed: number | null;
  steamCoverUrl: string;
}

interface Row {
  steamAppId: number;
  name: string;
  playtimeMinutes: number;
  playtime2WeeksMinutes: number | null;
  lastPlayed: number | null;
  steamCoverUrl: string;
  matches: IgdbHit[];
  matchIdx: number;
  platform: string;
  include: boolean;
  searching: boolean;
}

interface SteamDiagnostic {
  ok: boolean;
  steamId64: string;
  personaName: string;
  avatarUrl: string | null;
  profileUrl: string | null;
  steamLevel: number | null;
  profilePublic: boolean;
  gameDetailsPublic: boolean;
  totalOwnedGames: number | null;
  playedGames: number | null;
  totalPlaytimeHours: number | null;
  recentlyPlayedCount: number | null;
  privacyWarning: string | null;
}

const IMPORT_CHUNK = 100;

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

function defaultPlatform(match: IgdbHit | undefined): string {
  if ((PLATFORM_OPTIONS as readonly string[]).includes("PC")) return "PC";
  if (match?.platforms?.length) {
    const p = pickPreferredPlatform(match.platforms);
    if ((PLATFORM_OPTIONS as readonly string[]).includes(p)) return p;
  }
  return PLATFORM_OPTIONS[0];
}

export default function SteamImport({
  initialSteamId,
  available,
  personaName,
  avatarUrl,
  steamLevel,
  lastConnectedAt,
  lastError,
  openidBanner,
  onSteamIdChanged,
}: {
  initialSteamId: string;
  available: boolean;
  personaName?: string | null;
  avatarUrl?: string | null;
  steamLevel?: number | null;
  lastConnectedAt?: string | null;
  lastError?: string | null;
  openidBanner?: { ok: boolean; text: string } | null;
  onSteamIdChanged?: (next: string) => void;
}) {
  const { startSync, activeJob } = useSync();
  const [steamId, setSteamId] = useState(initialSteamId);
  const [savedId, setSavedId] = useState(initialSteamId);
  const [testing, setTesting] = useState(false);
  const [diagnostic, setDiagnostic] = useState<SteamDiagnostic | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [playedOnly, setPlayedOnly] = useState(true);
  const [skipIgdb, setSkipIgdb] = useState(false);
  const [adding, setAdding] = useState(false);
  const [done, setDone] = useState<{ imported: number; skipped: number } | null>(null);

  async function saveSteamId(value: string) {
    const next = value.trim();
    if (next === savedId) return;
    try {
      const res = await fetch("/api/prefs", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ steamId: next }),
      });
      const data = await res.json();
      setSavedId(data.steamId ?? "");
      setSteamId(data.steamId ?? "");
      onSteamIdChanged?.(data.steamId ?? "");
      setMsg("Steam ID saved.");
    } catch {
      setMsg("Couldn't save Steam ID.");
    }
  }

  async function testConnection() {
    setTesting(true);
    setMsg(null);
    setDiagnostic(null);
    try {
      const res = await fetch("/api/steam/test", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Steam connection test failed.");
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
    setDone(null);
    setRows([]);
    setProgress("Reading your Steam library & playtimes…");
    try {
      const res = await fetch("/api/steam/scan", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed.");

      const games: SteamGame[] = data.games ?? [];
      if (games.length === 0) {
        setProgress(null);
        setMsg(
          data.total > 0
            ? `All ${data.total} games in your Steam library are already imported (playtimes updated!).`
            : "No games found on that Steam account."
        );
        return;
      }

      const out: Row[] = [];
      if (skipIgdb) {
        // Ultra-fast mode: use official Steam 600x900 library portrait art directly!
        for (const g of games) {
          out.push({
            ...g,
            matches: [],
            matchIdx: -1,
            platform: "PC",
            include: true,
            searching: false,
          });
        }
      } else {
        for (let i = 0; i < games.length; i += 4) {
          setProgress(`Matching ${Math.min(i + 4, games.length)} of ${games.length} against IGDB…`);
          const batch = games.slice(i, i + 4);
          const results = await Promise.all(batch.map((g) => searchIgdb(g.name)));
          batch.forEach((g, j) => {
            const matches = results[j];
            out.push({
              ...g,
              matches,
              matchIdx: matches.length > 0 ? 0 : -1,
              platform: defaultPlatform(matches[0]),
              include: true,
              searching: false,
            });
          });
        }
      }
      setRows(out);
      setProgress(null);
      const playedCount = out.filter((r) => r.playtimeMinutes > 0).length;
      setMsg(
        `${out.length} new game${out.length === 1 ? "" : "s"} found` +
          (data.skipped ? ` (${data.skipped} already in collection)` : "") +
          ` — ${playedCount} with playtime logged.`
      );
    } catch (e: any) {
      setProgress(null);
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  function patch(appId: number, next: Partial<Row>) {
    setRows((rs) => rs.map((r) => (r.steamAppId === appId ? { ...r, ...next } : r)));
  }

  async function research(r: Row) {
    patch(r.steamAppId, { searching: true });
    const matches = await searchIgdb(r.name);
    patch(r.steamAppId, {
      matches,
      matchIdx: matches.length > 0 ? 0 : -1,
      platform: defaultPlatform(matches[0]),
      searching: false,
    });
  }

  async function addAll() {
    const games = visibleRows
      .filter((r) => r.include)
      .map((r) => {
        const m = r.matchIdx >= 0 ? r.matches[r.matchIdx] : undefined;
        return {
          igdbId: m?.igdbId,
          title: (m?.title ?? r.name).trim(),
          platform: r.platform,
          format: "Digital" as const,
          steamAppId: r.steamAppId,
          playtimeMinutes: r.playtimeMinutes,
          playtime2WeeksMinutes: r.playtime2WeeksMinutes,
          lastPlayed: r.lastPlayed,
        };
      })
      .filter((g) => g.title && g.platform);

    if (games.length === 0) {
      setMsg("Nothing selected to add.");
      return;
    }

    setAdding(true);
    setMsg(null);
    try {
      let imported = 0;
      let skipped = 0;
      for (let i = 0; i < games.length; i += IMPORT_CHUNK) {
        const res = await fetch("/api/games/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ games: games.slice(i, i + IMPORT_CHUNK) }),
        });
        const r = await res.json();
        if (!res.ok) throw new Error(r.error ?? "Import failed.");
        imported += r.imported ?? 0;
        skipped += r.skipped ?? 0;
      }
      setDone({ imported, skipped });
      setRows([]);
      setMsg(null);
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setAdding(false);
    }
  }

  async function triggerSync(force: boolean) {
    setMsg(null);
    try {
      await startSync({ kind: "steam", force, pullNewGames: false });
    } catch (e: any) {
      setMsg(e.message);
    }
  }

  const visibleRows = playedOnly ? rows.filter((r) => r.playtimeMinutes > 0) : rows;
  const includeCount = visibleRows.filter((r) => r.include).length;
  const unplayedCount = rows.length - rows.filter((r) => r.playtimeMinutes > 0).length;

  const shownAvatar = diagnostic?.avatarUrl ?? avatarUrl;
  const shownName = diagnostic?.personaName ?? personaName;
  const shownLevel = diagnostic?.steamLevel ?? steamLevel;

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
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-500/15 font-display text-xs font-bold text-parchment">
              STEAM
            </div>
          )}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-bold text-parchment">
                Steam Account &amp; Library
              </h2>
              {shownName && (
                <span className="rounded-full border border-ink-line bg-ink-softer px-2 py-0.5 text-[11px] font-medium text-parchment">
                  {shownName}
                  {shownLevel != null ? ` · Lv ${shownLevel}` : ""}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm text-mute">
              Link via Steam OpenID in one click, sync playtimes, achievements, and high-res Steam library covers.
            </p>
          </div>
        </div>

        <a href="/api/steam/openid/start" className="btn-primary text-xs">
          <LogIn className="h-3.5 w-3.5" />
          {savedId ? "Relink via Steam" : "Sign in with Steam"}
        </a>
      </div>

      {openidBanner && (
        <div
          className={`mt-4 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            openidBanner.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-red-500/30 bg-red-500/10 text-red-400"
          }`}
        >
          {openidBanner.ok ? (
            <CheckCircle2 className="h-4 w-4 flex-shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
          )}
          <span>{openidBanner.text}</span>
        </div>
      )}

      {!available && (
        <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber/35 bg-amber/10 p-3 text-xs text-amber">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>
            The site admin needs to add a free Steam Web API key (and enable Steam) in{" "}
            <strong>Settings → Site Administration</strong> before scanning or syncing achievements.
          </span>
        </div>
      )}

      {/* Diagnostic / Privacy Health Card */}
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
                    {diagnostic.personaName}{" "}
                    <span className="font-normal text-mute">({diagnostic.steamId64})</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      diagnostic.profilePublic
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-red-500/20 text-red-400"
                    }`}
                  >
                    Profile: {diagnostic.profilePublic ? "Public" : "Private"}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      diagnostic.gameDetailsPublic
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-red-500/20 text-red-400"
                    }`}
                  >
                    Game Details: {diagnostic.gameDetailsPublic ? "Public" : "Private"}
                  </span>
                </div>
              </div>

              {diagnostic.gameDetailsPublic && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-mute">
                  <span>
                    <strong className="text-parchment">{diagnostic.totalOwnedGames}</strong> owned
                  </span>
                  <span>
                    <strong className="text-parchment">{diagnostic.playedGames}</strong> played
                  </span>
                  <span>
                    <strong className="text-parchment">
                      {diagnostic.totalPlaytimeHours?.toLocaleString()}h
                    </strong>{" "}
                    total playtime
                  </span>
                  {diagnostic.recentlyPlayedCount != null && (
                    <span>
                      <strong className="text-parchment">{diagnostic.recentlyPlayedCount}</strong>{" "}
                      played in last 2 weeks
                    </span>
                  )}
                </div>
              )}

              {diagnostic.privacyWarning && (
                <p className="text-amber">
                  {diagnostic.privacyWarning}{" "}
                  <a
                    href="https://steamcommunity.com/my/edit/settings"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 underline"
                  >
                    Open Steam Privacy Settings <ExternalLink className="h-3 w-3" />
                  </a>
                </p>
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

      {/* Manual SteamID input */}
      <div className="mt-5">
        <label className="label">SteamID64, vanity name, or profile URL</label>
        <input
          className="field"
          value={steamId}
          placeholder="76561198… or https://steamcommunity.com/id/yourname"
          onChange={(e) => setSteamId(e.target.value)}
          onBlur={(e) => saveSteamId(e.target.value)}
        />
        {lastConnectedAt && !lastError && (
          <p className="mt-1 text-[11px] text-mute">
            Last verified {new Date(lastConnectedAt).toLocaleString()}
          </p>
        )}
      </div>

      {/* Scan options + action buttons */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={testConnection}
          disabled={testing || !available || !savedId}
          className="btn-secondary text-xs"
        >
          <PlugZap className={`h-3.5 w-3.5 ${testing ? "animate-pulse" : ""}`} />
          {testing ? "Testing…" : "Test connection"}
        </button>

        <button
          type="button"
          onClick={scan}
          disabled={busy || adding || !available || !savedId}
          className="btn-secondary text-xs"
        >
          <Search className="h-3.5 w-3.5" />
          {busy ? "Scanning…" : "Scan library to import"}
        </button>

        <button
          type="button"
          onClick={() => triggerSync(false)}
          disabled={!!activeJob || !available || !savedId}
          className="btn-secondary text-xs"
          title="Fast delta sync — refreshes playtimes & syncs achievements for newly played games"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${activeJob?.kind === "steam" ? "animate-spin text-amber" : ""}`}
          />
          Quick sync Steam
        </button>

        <button
          type="button"
          onClick={() => triggerSync(true)}
          disabled={!!activeJob || !available || !savedId}
          className="btn-ghost text-xs"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Force full resync
        </button>
      </div>

      <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-xs text-mute">
        <input
          type="checkbox"
          checked={skipIgdb}
          onChange={(e) => setSkipIgdb(e.target.checked)}
          className="accent-amber"
        />
        Fast scan (skip IGDB lookup and use official Steam portrait covers directly)
      </label>

      {(progress || msg) && <p className="mt-3 text-xs text-amber">{progress ?? msg}</p>}

      {done && (
        <p className="mt-3 text-sm text-emerald-400">
          Imported {done.imported} game{done.imported === 1 ? "" : "s"}
          {done.skipped ? `, skipped ${done.skipped} already in your collection` : ""}.
        </p>
      )}

      {/* Import review list */}
      {rows.length > 0 && (
        <div className="mt-5 border-t border-ink-line pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-mute">
                <strong className="text-parchment">{visibleRows.length}</strong> shown ·{" "}
                <strong className="text-parchment">{includeCount}</strong> ticked
                {playedOnly && unplayedCount > 0 ? ` · ${unplayedCount} unplayed hidden` : ""}
              </p>
              <label className="mt-1 flex cursor-pointer items-center gap-1.5 text-xs text-mute">
                <input
                  type="checkbox"
                  checked={playedOnly}
                  onChange={(e) => setPlayedOnly(e.target.checked)}
                  className="accent-amber"
                />
                Only show games with playtime
              </label>
            </div>
            <button
              type="button"
              onClick={addAll}
              disabled={adding || includeCount === 0}
              className="btn-primary text-xs"
            >
              {adding ? "Importing…" : `Import ${includeCount} game${includeCount === 1 ? "" : "s"}`}
            </button>
          </div>

          <div className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
            {visibleRows.map((r) => {
              const m = r.matchIdx >= 0 ? r.matches[r.matchIdx] : undefined;
              const thumb = m?.coverUrl ?? r.steamCoverUrl;
              const playtime = formatPlaytimeCompact(r.playtimeMinutes) ?? "unplayed";
              return (
                <div
                  key={r.steamAppId}
                  className={`rounded-xl border border-ink-line bg-ink-softer/50 p-2.5 transition ${
                    r.include ? "" : "opacity-45"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={r.include}
                      onChange={(e) => patch(r.steamAppId, { include: e.target.checked })}
                      className="mt-1.5 accent-amber"
                    />
                    <div className="relative h-14 w-10 flex-shrink-0 overflow-hidden rounded bg-ink-softer">
                      <img src={thumb} alt="" className="h-full w-full object-cover" />
                    </div>
                    <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_7.5rem]">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium text-parchment">{r.name}</p>
                        <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-mute">
                          <Clock className="h-3 w-3" />
                          {playtime}
                        </p>
                        <div>
                          <button
                            type="button"
                            onClick={() => research(r)}
                            disabled={r.searching}
                            className="mt-0.5 text-[11px] text-amber hover:underline disabled:opacity-50"
                          >
                            {r.searching ? "Searching…" : "Search IGDB"}
                          </button>
                        </div>
                      </div>
                      <select
                        className="field text-xs"
                        value={r.matchIdx}
                        onChange={(e) => {
                          const idx = Number(e.target.value);
                          patch(r.steamAppId, {
                            matchIdx: idx,
                            platform: defaultPlatform(idx >= 0 ? r.matches[idx] : undefined),
                          });
                        }}
                      >
                        {r.matches.map((mm, i) => (
                          <option key={mm.igdbId} value={i}>
                            IGDB: {mm.title}
                            {mm.releaseDate ? ` (${mm.releaseDate.slice(0, 4)})` : ""}
                          </option>
                        ))}
                        <option value={-1}>Use Steam title &amp; cover</option>
                      </select>
                      <select
                        className="field text-xs"
                        value={r.platform}
                        onChange={(e) => patch(r.steamAppId, { platform: e.target.value })}
                      >
                        {PLATFORM_OPTIONS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setRows((rs) => rs.filter((x) => x.steamAppId !== r.steamAppId))
                      }
                      className="mt-1 rounded p-1 text-mute hover:text-red-400"
                      aria-label="Dismiss"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
