"use client";

// PlayStation trophy sync, its own component (previously inline in
// Settings). Three independent actions now instead of two:
//  - "Scan for games" lists every PSN title on the account. Each row
//    defaults to whatever /api/psn/scan suggests: an existing unlinked
//    collection game if one looks like a match, or — when there isn't
//    one — "Add as new game", since every title PSN returns here has, by
//    definition, actually been launched (that's when Sony allocates its
//    trophy set). That default is what makes this "automatic": nothing
//    needs decided by hand unless the suggestion is wrong.
//  - "Link & sync selected" splits the ticked rows into two calls:
//    /api/psn/apply for anything pointed at an existing game,
//    /api/psn/import for anything left on "Add as new game" (which also
//    searches IGDB first for cover art, same as Steam library import).
//  - "Sync linked games" refreshes everything already linked.

import { useState } from "react";
import { PLATFORM_OPTIONS } from "@/lib/platforms";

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
  defined: TrophyCounts;
  earned: TrophyCounts;
  suggestedGameId: string | null;
}

interface ScanResult {
  proposals: Proposal[];
  games: { id: string; title: string; platform: string }[];
  linkedCount: number;
}

interface Row extends Proposal {
  choice: string; // "" skip | "NEW" | an existing game's id
  matches: IgdbHit[];
  matchIdx: number; // -1 = no IGDB match / add as typed
  platform: string;
  format: "Physical" | "Digital";
  searching: boolean;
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
  onToggle,
  onSaveOnlineId,
  onSaveNpsso,
}: {
  enabled: boolean;
  onlineId: string;
  hasNpsso: boolean;
  onToggle: (v: boolean) => void;
  onSaveOnlineId: (v: string) => void;
  onSaveNpsso: (v: string) => void;
}) {
  const [npssoInput, setNpssoInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [linkedCount, setLinkedCount] = useState(0);
  const [games, setGames] = useState<{ id: string; title: string; platform: string }[]>([]);
  const [rows, setRows] = useState<Row[]>([]);

  async function scan() {
    setBusy(true);
    setMsg(null);
    setRows([]);
    try {
      const res = await fetch("/api/psn/scan", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed");
      const scanResult = data as ScanResult;
      setLinkedCount(scanResult.linkedCount);
      setGames(scanResult.games);

      if (scanResult.proposals.length === 0) {
        setMsg("Every PSN game is already linked, or none were found on that account.");
        return;
      }

      const out: Row[] = [];
      for (let i = 0; i < scanResult.proposals.length; i += 4) {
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
      const newCount = out.filter((r) => r.choice === NEW).length;
      setMsg(
        `Found ${out.length} game${out.length === 1 ? "" : "s"} — ` +
          `${newCount} queued to add as new, ${out.length - newCount} matched to an existing game. ` +
          `Review below, then Link & sync.`
      );
    } catch (e: any) {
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
        `Linked ${linked}, added ${imported} new` +
          (platinums ? ` (${platinums} with the platinum already earned)` : "") +
          (errors.length ? `. ${errors.length} failed — try those again later.` : ".")
      );
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function syncAll() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/psn/sync-all", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Sync failed");
      setMsg(
        data.synced === 0 && data.remaining === 0
          ? "No linked games to sync yet — scan and link some above first."
          : `Synced ${data.synced} game${data.synced === 1 ? "" : "s"}` +
              (data.remaining ? `. ${data.remaining} left — press again to continue.` : ".") +
              (data.errors?.length ? ` ${data.errors.length} failed.` : "")
      );
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }

  const selectedCount = rows.filter((r) => r.choice !== "").length;

  return (
    <section className="rounded-card border border-ink-line bg-ink-soft p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold text-parchment">PlayStation trophies</h2>
        <Toggle checked={enabled} onChange={onToggle} />
      </div>
      <p className="mt-1 text-sm text-mute">
        Pulls every PSN title you&rsquo;ve played — whether it&rsquo;s already in your
        collection or not — along with its full trophy list. A title only
        shows up here once you&rsquo;ve actually launched it, so there&rsquo;s nothing
        to filter: everything found has time logged against it. Earning the
        platinum also marks the game <span className="text-parchment">Platinum/100% Achieved</span>.
      </p>
      <p className="mt-2 text-xs text-mute">
        Token: sign in at playstation.com, then open{" "}
        <a
          className="text-amber underline"
          href="https://ca.account.sony.com/api/v1/ssocookie"
          target="_blank"
          rel="noopener noreferrer"
        >
          ca.account.sony.com/api/v1/ssocookie
        </a>{" "}
        and copy the <code>npsso</code> value. It lasts about two months.
      </p>

      <div className="mt-4 grid grid-cols-2 gap-4">
        <div>
          <label className="label">PSN Online ID</label>
          <input
            className="field"
            defaultValue={onlineId}
            onBlur={(e) => onSaveOnlineId(e.target.value)}
          />
        </div>
        <div>
          <label className="label">
            NPSSO token {hasNpsso && <span className="text-xs text-mute">(currently set)</span>}
          </label>
          <input
            type="password"
            className="field"
            placeholder={hasNpsso ? "••••••••" : ""}
            value={npssoInput}
            onChange={(e) => setNpssoInput(e.target.value)}
            onBlur={() => {
              if (npssoInput) {
                onSaveNpsso(npssoInput);
                setNpssoInput("");
              }
            }}
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={scan} disabled={busy || !enabled} className="btn-secondary text-xs">
          {busy ? "Working…" : "Scan for games"}
        </button>
        <button
          type="button"
          onClick={syncAll}
          disabled={busy || !enabled}
          className="btn-secondary text-xs"
        >
          {busy ? "Working…" : "Sync linked games"}
        </button>
        {msg && <span className="text-xs text-amber">{msg}</span>}
      </div>

      {rows.length > 0 && (
        <div className="mt-4 space-y-2">
          <p className="text-xs text-mute">
            {selectedCount} of {rows.length} ticked · {linkedCount} already linked.
          </p>
          {rows.map((r) => (
            <div key={r.npCommunicationId} className="rounded-card border border-ink-line bg-ink p-2">
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-[1fr_1fr] sm:items-start sm:gap-3">
                <span className="text-sm text-parchment">
                  {r.psnName}
                  <span className="text-xs text-mute">
                    {" "}
                    · {r.psnPlatform} · {totalOf(r.earned)}/{totalOf(r.defined)} earned
                  </span>
                </span>
                <select
                  className="field text-xs"
                  value={r.choice}
                  onChange={(e) => patch(r.npCommunicationId, { choice: e.target.value })}
                >
                  <option value="">— skip —</option>
                  <option value={NEW}>+ Add as new game</option>
                  {games.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title} — {g.platform}
                    </option>
                  ))}
                </select>
              </div>

              {r.choice === NEW && (
                <div className="mt-2 grid grid-cols-1 gap-2 pl-0 sm:grid-cols-[1fr_8rem_8rem] sm:items-center">
                  <div>
                    <select
                      className="field text-xs"
                      value={r.matchIdx}
                      onChange={(e) => patch(r.npCommunicationId, { matchIdx: Number(e.target.value) })}
                    >
                      {r.matches.map((m, i) => (
                        <option key={m.igdbId} value={i}>
                          {m.title}
                          {m.releaseDate ? ` (${m.releaseDate.slice(0, 4)})` : ""}
                        </option>
                      ))}
                      <option value={-1}>Add as typed — no IGDB</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => research(r)}
                      disabled={r.searching}
                      className="mt-1 text-[10px] text-amber hover:underline disabled:opacity-50"
                    >
                      {r.searching ? "searching…" : "re-search IGDB"}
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
                      patch(r.npCommunicationId, { format: e.target.value as "Physical" | "Digital" })
                    }
                  >
                    <option>Physical</option>
                    <option>Digital</option>
                  </select>
                </div>
              )}
            </div>
          ))}
          <div className="pt-2">
            <button type="button" onClick={applySelected} disabled={busy} className="btn-primary text-xs">
              Link &amp; sync selected
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`h-6 w-11 rounded-full transition ${checked ? "bg-amber" : "bg-ink-line"}`}
    >
      <span
        className={`block h-5 w-5 translate-x-0.5 rounded-full bg-ink transition ${
          checked ? "translate-x-[22px] bg-ink" : ""
        }`}
      />
    </button>
  );
}
