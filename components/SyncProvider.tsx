"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  X,
  ChevronDown,
  ChevronUp,
  Square,
} from "lucide-react";

export interface SyncJobRecord {
  id: string;
  kind: "full" | "psn" | "steam" | "retroachievements" | "games";
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  phase: string;
  total: number;
  completed: number;
  succeeded: number;
  skipped: number;
  added: number;
  failed: number;
  errors: { title: string; source?: string; message: string }[];
  startedAt: string;
  finishedAt: string | null;
}

export interface StartSyncPayload {
  kind: SyncJobRecord["kind"];
  force?: boolean;
  pullNewGames?: boolean;
  gameIds?: string[];
}

interface SyncContextValue {
  activeJob: SyncJobRecord | null;
  recentJobs: SyncJobRecord[];
  starting: boolean;
  startSync: (payload: StartSyncPayload) => Promise<SyncJobRecord | null>;
  cancelJob: (jobId: string) => Promise<void>;
  refreshJobs: () => Promise<void>;
}

const SyncContext = createContext<SyncContextValue>({
  activeJob: null,
  recentJobs: [],
  starting: false,
  startSync: async () => null,
  cancelJob: async () => {},
  refreshJobs: async () => {},
});

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [jobs, setJobs] = useState<SyncJobRecord[]>([]);
  const [starting, setStarting] = useState(false);
  const [dismissedId, setDismissedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const prevActiveIdRef = useRef<string | null>(null);

  const isAuthPage = pathname === "/login" || pathname.startsWith("/invite/");

  const refreshJobs = useCallback(async () => {
    if (isAuthPage) return;
    try {
      const res = await fetch("/api/sync/jobs", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.jobs)) {
        setJobs(data.jobs);
      }
    } catch {
      // Transient network hiccup; next poll will recover.
    }
  }, [isAuthPage]);

  useEffect(() => {
    refreshJobs();
  }, [refreshJobs]);

  const activeJob =
    jobs.find((j) => j.status === "queued" || j.status === "running") ?? null;

  // Poll every 1.4s while a job is running; refresh page automatically upon completion.
  useEffect(() => {
    if (activeJob) {
      prevActiveIdRef.current = activeJob.id;
      const timer = setInterval(refreshJobs, 1400);
      return () => clearInterval(timer);
    }
    if (prevActiveIdRef.current) {
      prevActiveIdRef.current = null;
      router.refresh();
    }
  }, [activeJob, refreshJobs, router]);

  const startSync = useCallback(
    async (payload: StartSyncPayload): Promise<SyncJobRecord | null> => {
      setStarting(true);
      setDismissedId(null);
      try {
        const res = await fetch("/api/sync/jobs", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Failed to start sync.");
        if (data?.job) {
          setJobs((prev) => [data.job, ...prev.filter((j) => j.id !== data.job.id)]);
          return data.job as SyncJobRecord;
        }
        return null;
      } finally {
        setStarting(false);
      }
    },
    []
  );

  const cancelJob = useCallback(
    async (jobId: string) => {
      await fetch(`/api/sync/jobs/${jobId}`, { method: "DELETE" }).catch(() => {});
      await refreshJobs();
    },
    [refreshJobs]
  );

  // Show the active job, OR a very recently finished job (within last 60s) unless dismissed.
  const latestJob = jobs[0] ?? null;
  const showBanner =
    !isAuthPage &&
    latestJob &&
    latestJob.id !== dismissedId &&
    (latestJob.status === "queued" ||
      latestJob.status === "running" ||
      (latestJob.finishedAt &&
        Date.now() - new Date(latestJob.finishedAt).getTime() < 60_000));

  const pct =
    latestJob && latestJob.total > 0
      ? Math.min(100, Math.round((latestJob.completed / latestJob.total) * 100))
      : latestJob?.status === "completed"
      ? 100
      : 0;

  return (
    <SyncContext.Provider
      value={{
        activeJob,
        recentJobs: jobs,
        starting,
        startSync,
        cancelJob,
        refreshJobs,
      }}
    >
      {children}

      {showBanner && latestJob && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 bottom-4 z-50 overflow-hidden rounded-card border border-ink-line bg-ink-soft/95 shadow-card-hover backdrop-blur-md sm:inset-x-auto sm:right-4 sm:w-96"
        >
          <div className="flex items-start gap-3 p-3.5">
            <div className="mt-0.5 flex-shrink-0">
              {latestJob.status === "running" || latestJob.status === "queued" ? (
                <RefreshCw className="h-4 w-4 animate-spin text-amber" />
              ) : latestJob.status === "completed" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              ) : (
                <AlertCircle className="h-4 w-4 text-red-400" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="font-display text-xs font-semibold uppercase tracking-wider text-parchment">
                  {latestJob.kind === "full"
                    ? "Library Sync"
                    : latestJob.kind === "psn"
                    ? "PlayStation Sync"
                    : latestJob.kind === "steam"
                    ? "Steam Sync"
                    : latestJob.kind === "retroachievements"
                    ? "RetroAchievements Sync"
                    : "Game Sync"}
                </p>
                {latestJob.total > 0 && (
                  <span className="tabular-nums text-[11px] font-medium text-mute">
                    {latestJob.completed}/{latestJob.total} ({pct}%)
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-mute" title={latestJob.phase}>
                {latestJob.phase}
              </p>

              {(latestJob.status === "running" || latestJob.status === "queued") && (
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ink-softer">
                  <div
                    className={`h-full rounded-full bg-amber transition-all duration-300 ${
                      latestJob.total === 0 ? "w-1/3 animate-pulse" : ""
                    }`}
                    style={latestJob.total > 0 ? { width: `${pct}%` } : undefined}
                  />
                </div>
              )}

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-mute">
                {latestJob.added > 0 && (
                  <span className="text-amber">+{latestJob.added} new</span>
                )}
                {latestJob.succeeded > 0 && <span>{latestJob.succeeded} updated</span>}
                {latestJob.skipped > 0 && <span>{latestJob.skipped} unchanged</span>}
                {latestJob.failed > 0 && (
                  <span className="text-red-400">{latestJob.failed} failed</span>
                )}
              </div>
            </div>

            <div className="flex flex-shrink-0 items-center gap-1">
              {latestJob.errors?.length > 0 && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="rounded p-1 text-mute hover:bg-ink-softer hover:text-parchment"
                  aria-label="Toggle error details"
                >
                  {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                </button>
              )}
              {latestJob.status === "running" || latestJob.status === "queued" ? (
                <button
                  type="button"
                  onClick={() => cancelJob(latestJob.id)}
                  className="rounded p-1 text-mute hover:bg-ink-softer hover:text-red-400"
                  title="Cancel sync"
                  aria-label="Cancel sync"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setDismissedId(latestJob.id)}
                  className="rounded p-1 text-mute hover:bg-ink-softer hover:text-parchment"
                  aria-label="Dismiss"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {expanded && latestJob.errors?.length > 0 && (
            <div className="max-h-40 space-y-1 overflow-y-auto border-t border-ink-line bg-ink-softer/60 px-3.5 py-2.5 text-[11px]">
              {latestJob.errors.map((err, idx) => (
                <div key={idx} className="text-red-400">
                  <span className="font-medium text-parchment">{err.title}:</span> {err.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </SyncContext.Provider>
  );
}

export function useSync() {
  return useContext(SyncContext);
}
