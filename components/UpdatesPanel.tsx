"use client";

import { useEffect, useState } from "react";

interface ReleaseChange {
  version: string;
  tag: string;
  name: string;
  notes: string;
  publishedAt: string | null;
  url: string;
}
interface CheckResult {
  current: string;
  latest: ReleaseChange | null;
  changes: ReleaseChange[];
  mode: "docker" | "manual";
}
interface StatusResult {
  mode: "docker" | "manual";
  version: string;
  running: boolean;
  last: { ok: boolean | null; message: string; finishedAt?: string } | null;
}

// Self-contained, like SteamImport/SteamAchievements/etc — fetches and
// saves its own slice of /api/settings rather than threading state
// through the parent Settings page.
export default function UpdatesPanel() {
  const [repo, setRepo] = useState("");
  const [autoCheck, setAutoCheck] = useState(true);
  const [hasToken, setHasToken] = useState(false);
  const [tokenInput, setTokenInput] = useState("");
  const [mode, setMode] = useState<"docker" | "manual">("manual");
  const [version, setVersion] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const [checking, setChecking] = useState(false);
  const [check, setCheck] = useState<CheckResult | null>(null);
  const [applying, setApplying] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    fetch("/api/settings")
      .then((r) => r.json())
      .then((d) => {
        setRepo(d.updateRepo ?? "");
        setAutoCheck(!!d.autoCheckUpdates);
        setHasToken(!!d.hasUpdateGithubToken);
      })
      .catch(() => {});
    fetch("/api/update/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: StatusResult | null) => {
        if (!d) return;
        setMode(d.mode);
        setVersion(d.version);
      })
      .catch(() => {});
  }, []);

  async function save(patch: Record<string, unknown>) {
    setMsg(null);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (data.error) {
      setMsg(data.error);
      return;
    }
    setRepo(data.updateRepo ?? repo);
    setAutoCheck(!!data.autoCheckUpdates);
    setHasToken(!!data.hasUpdateGithubToken);
    setTokenInput("");
    setMsg("Saved.");
  }

  async function runCheck() {
    setChecking(true);
    setError(null);
    setCheck(null);
    try {
      const res = await fetch("/api/update/check");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Update check failed.");
      setCheck(data);
      if (!data.latest) setMsg("You're on the latest version.");
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setChecking(false);
    }
  }

  // Polls /api/update/status until the version changes (the new container
  // answering) or the helper reports failure. The old container gets
  // stopped/replaced partway through, so requests here will simply fail
  // for a few seconds in the middle of that — expected, not an error.
  function watchUpdate(targetVersion: string, since: number) {
    const poll = async () => {
      try {
        const res = await fetch("/api/update/status");
        if (res.ok) {
          const d: StatusResult = await res.json();
          if (d.version === targetVersion) {
            setDone(true);
            setProgress("Updated — reloading...");
            setTimeout(() => window.location.reload(), 1200);
            return;
          }
          if (d.last && d.last.ok === false && d.last.finishedAt && Date.parse(d.last.finishedAt) > since) {
            setError(d.last.message);
            setApplying(false);
            return;
          }
        }
      } catch {
        /* restarting — keep polling */
      }
      if (Date.now() - since < 15 * 60_000) setTimeout(poll, 3000);
      else {
        setError("The update is taking longer than expected. Check the GameVault container's logs.");
        setApplying(false);
      }
    };
    setTimeout(poll, 4000);
  }

  async function applyUpdate(targetVersion: string) {
    setApplying(true);
    setError(null);
    setDone(false);
    setProgress("Downloading and restarting...");
    const since = Date.now();
    try {
      const res = await fetch("/api/update/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: targetVersion }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't start the update.");
      setProgress(data.message);
      watchUpdate(targetVersion, since);
    } catch (e: any) {
      setError(e.message);
      setApplying(false);
    }
  }

  function closeCheck() {
    if (applying && !done) return; // don't let an in-progress update vanish
    setCheck(null);
    setError(null);
    setProgress(null);
    setDone(false);
  }

  return (
    <section className="rounded-card border border-ink-line bg-ink-soft p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-bold text-parchment">Updates</h2>
        <button type="button" onClick={runCheck} disabled={checking} className="btn-secondary text-xs">
          {checking ? "Checking…" : "Check now"}
        </button>
      </div>
      <p className="mt-1 text-sm text-mute">
        GameVault v{version || "…"}
        <br />
        Releases from github.com/{repo || "…"} ·{" "}
        {mode === "docker"
          ? "one-click updates on"
          : "update by redeploying (mount the Docker socket for one-click updates — see the README)"}
      </p>

      <div className="mt-4 flex items-center justify-between">
        <span className="text-sm font-medium text-parchment">
          Check for updates when I open GameVault
        </span>
        <Toggle checked={autoCheck} onChange={(v) => save({ autoCheckUpdates: v })} />
      </div>

      <div className="mt-4">
        <label className="label">GitHub repo (owner/name)</label>
        <input
          className="field"
          value={repo}
          onChange={(e) => setRepo(e.target.value)}
          onBlur={() => repo.trim() && save({ updateRepo: repo })}
        />
      </div>

      <div className="mt-4">
        <label className="label">
          GitHub token (only needed for a private repo){" "}
          {hasToken && <span className="text-xs text-mute">(currently set)</span>}
        </label>
        <div className="flex gap-2">
          <input
            type="password"
            className="field flex-1"
            placeholder={hasToken ? "••••••••" : ""}
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
          />
          <button
            type="button"
            onClick={() => tokenInput && save({ updateGithubToken: tokenInput })}
            className="btn-secondary text-xs"
          >
            Save
          </button>
        </div>
        <p className="mt-1 text-xs text-mute">
          Use a fine-grained token with read-only "Contents" access to just this repository.
        </p>
      </div>

      {msg && <p className="mt-3 text-sm text-amber">{msg}</p>}

      {check && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 pt-12 sm:pt-20"
          onClick={closeCheck}
        >
          <div
            className="w-full max-w-2xl rounded-card border border-ink-line bg-ink-soft p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            {check.latest ? (
              <>
                <h3 className="font-display text-lg font-bold text-parchment">A new GameVault is here</h3>
                <p className="mt-1 text-sm text-mute">
                  v{check.current} → v{check.latest.version} · {check.changes.length} release
                  {check.changes.length === 1 ? "" : "s"} since yours
                </p>
                <div className="mt-4 max-h-[50vh] space-y-4 overflow-y-auto">
                  {check.changes.map((c) => (
                    <div key={c.tag}>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-amber/20 px-2 py-0.5 text-xs font-bold text-amber">
                          v{c.version}
                        </span>
                        {c.publishedAt && (
                          <span className="text-xs text-mute">
                            {new Date(c.publishedAt).toLocaleDateString(undefined, {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-parchment/90">{c.notes || "No notes."}</p>
                    </div>
                  ))}
                </div>

                {(progress || error) && (
                  <p className={`mt-4 text-sm ${error ? "text-red-400" : "text-amber"}`}>{error || progress}</p>
                )}

                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" onClick={closeCheck} disabled={applying && !done} className="btn-secondary text-xs">
                    {done ? "Close" : "Update later"}
                  </button>
                  {mode === "docker" ? (
                    <button
                      type="button"
                      onClick={() => applyUpdate(check.latest!.version)}
                      disabled={applying}
                      className="btn-primary text-xs"
                    >
                      {applying ? "Updating…" : "Update now"}
                    </button>
                  ) : (
                    <a
                      href={check.latest.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary text-xs"
                    >
                      View release
                    </a>
                  )}
                </div>
                {mode !== "docker" && (
                  <p className="mt-2 text-xs text-mute">
                    No Docker socket mounted — update by running{" "}
                    <code>docker compose pull &amp;&amp; docker compose up -d</code> on the host, or mount{" "}
                    <code>/var/run/docker.sock</code> for one-click updates (see the README).
                  </p>
                )}
              </>
            ) : (
              <>
                <h3 className="font-display text-lg font-bold text-parchment">You're up to date</h3>
                <p className="mt-1 text-sm text-mute">Running v{check.current}.</p>
                <div className="mt-4 flex justify-end">
                  <button type="button" onClick={closeCheck} className="btn-secondary text-xs">
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// Same tiny toggle switch used elsewhere in Settings.
function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`h-6 w-11 flex-shrink-0 rounded-full transition ${checked ? "bg-amber" : "bg-ink-line"}`}
    >
      <span
        className={`block h-5 w-5 translate-x-0.5 rounded-full bg-ink transition ${
          checked ? "translate-x-[22px] bg-ink" : ""
        }`}
      />
    </button>
  );
}
