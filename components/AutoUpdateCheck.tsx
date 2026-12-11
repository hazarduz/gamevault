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

// Mounted once in the root layout (every page, not just Settings) so
// "Check for updates when I open GameVault" (Settings → Updates) actually
// does something — previously that toggle was saved but nothing ever read
// it. Runs on every full page load (same as BreezeMail's own unthrottled
// on-launch check — a refresh is "opening" it again), not just once per
// browser tab: client-side navigation within the app doesn't remount this
// component anyway, so a real re-check only happens on an actual reload.
// Admin-only (regular users can't act on an update), and silent unless
// there's genuinely something new: no toast, no console noise, on any
// failure.
export default function AutoUpdateCheck() {
  const [result, setResult] = useState<CheckResult | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const settingsRes = await fetch("/api/settings");
        if (!settingsRes.ok) return;
        const settings = await settingsRes.json();
        if (!settings.isAdmin || !settings.autoCheckUpdates) return;

        const res = await fetch("/api/update/check");
        if (!res.ok) return;
        const data: CheckResult = await res.json();
        if (!cancelled && data.latest) setResult(data);
      } catch {
        // Background courtesy check — never worth surfacing a failure for.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!result?.latest || dismissed) return null;

  return (
    <div className="fixed bottom-4 right-4 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-card border border-ink-line bg-ink-soft p-4 shadow-xl">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-display text-sm font-bold text-parchment">
            GameVault v{result.latest.version} is available
          </p>
          <p className="mt-1 text-xs text-mute">You're on v{result.current}.</p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="text-mute hover:text-parchment"
          aria-label="Dismiss"
        >
          ✕
        </button>
      </div>
      <a href="/settings" className="btn-primary mt-3 inline-block text-xs">
        View in Settings
      </a>
    </div>
  );
}
