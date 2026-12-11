"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Two home-page sync actions, decoupled from CollectionGrid's multi-select
// (that one still has its own "Sync achievements/trophies" for an actual
// selection) — these act on "everything" or "this page" with no selection
// needed first.
export default function SyncControls({ pageGameIds }: { pageGameIds: string[] }) {
  const router = useRouter();
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingPage, setSyncingPage] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const busy = syncingAll || syncingPage;

  async function syncNow() {
    setSyncingAll(true);
    setMsg(null);
    try {
      const res = await fetch("/api/games/sync-now", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Sync failed.");
      const parts: string[] = [];
      if (data.steamAdded || data.psnAdded) {
        parts.push(`+${data.steamAdded} Steam, +${data.psnAdded} PSN`);
      }
      parts.push(`refreshed ${data.achievementsSynced}`);
      if (data.achievementsRemaining) {
        parts.push(`${data.achievementsRemaining} left — click again to continue`);
      }
      const errCount = (data.addErrors?.length ?? 0) + (data.achievementErrors?.length ?? 0);
      if (errCount) parts.push(`${errCount} error${errCount === 1 ? "" : "s"}`);
      setMsg(parts.join(" · "));
      router.refresh();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setSyncingAll(false);
    }
  }

  async function syncPage() {
    if (pageGameIds.length === 0) return;
    setSyncingPage(true);
    setMsg(null);
    try {
      const res = await fetch("/api/games/bulk-sync-achievements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: pageGameIds }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Sync failed.");
      const parts = [`Synced ${data.synced}`];
      if (data.skipped) parts.push(`${data.skipped} not linked to anything`);
      if (data.errors?.length) {
        parts.push(`${data.errors.length} error${data.errors.length === 1 ? "" : "s"}`);
      }
      setMsg(parts.join(" · "));
      router.refresh();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setSyncingPage(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={syncNow}
          disabled={busy}
          className="btn-secondary text-xs"
          title="Pull in newly-played Steam/PSN games, then refresh achievements/trophies across your whole collection"
        >
          {syncingAll ? "Syncing…" : "Sync now"}
        </button>
        <button
          type="button"
          onClick={syncPage}
          disabled={busy}
          className="btn-secondary text-xs"
          title="Refresh achievements/trophies for just the games on this page"
        >
          {syncingPage ? "Refreshing…" : "Refresh this page"}
        </button>
      </div>
      {msg && <p className="max-w-xs text-right text-xs text-mute">{msg}</p>}
    </div>
  );
}
