"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";
import { PLAY_STATUS_OPTIONS } from "@/lib/play-status";

export default function FilterBar({ platforms }: { platforms: string[] }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [open, setOpen] = useState(false);
  const [align, setAlign] = useState<"left" | "right">("left");
  const ref = useRef<HTMLDivElement>(null);

  const status = sp.get("status") ?? "";
  const media = sp.get("media") ?? "";
  const platform = sp.get("platform") ?? "";
  const active = [status, media, platform].filter(Boolean).length;

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Keep the popover inside the viewport on every screen width so it never clips off the left/right edge.
  useLayoutEffect(() => {
    if (!open) return;
    const updateAlign = () => {
      const el = ref.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const popWidth = Math.min(256, window.innerWidth - 32);
      const margin = 12;
      const fitsLeft = rect.left + popWidth <= window.innerWidth - margin;
      const fitsRight = rect.right - popWidth >= margin;
      const inRightHalf = rect.left + rect.width / 2 > window.innerWidth / 2;

      if (inRightHalf && fitsRight) setAlign("right");
      else if (fitsLeft) setAlign("left");
      else if (fitsRight) setAlign("right");
      else setAlign("left");
    };
    updateAlign();
    window.addEventListener("resize", updateAlign);
    return () => window.removeEventListener("resize", updateAlign);
  }, [open]);

  function set(key: string, value: string) {
    const p = new URLSearchParams(sp.toString());
    if (value) p.set(key, value);
    else p.delete(key);
    p.delete("page");
    const qs = p.toString();
    router.push(qs ? `/?${qs}` : "/");
  }

  function clearAll() {
    const p = new URLSearchParams(sp.toString());
    p.delete("status");
    p.delete("media");
    p.delete("platform");
    p.delete("page");
    const qs = p.toString();
    router.push(qs ? `/?${qs}` : "/");
  }

  return (
    <div ref={ref} className="relative flex-shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className={`btn-secondary h-9 px-3 text-xs ${
          active > 0 ? "border-amber/60 text-parchment" : ""
        }`}
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        <span>Filters</span>
        {active > 0 && (
          <span className="flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-amber px-1 text-[10px] font-bold text-black">
            {active}
          </span>
        )}
      </button>

      {open && (
        <div
          className={`absolute top-full z-30 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-card border border-ink-line bg-ink-soft p-3.5 shadow-card-hover ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <div className="mb-2.5 flex items-center justify-between">
            <span className="font-display text-xs font-semibold uppercase tracking-wider text-mute">
              Filter library
            </span>
            {active > 0 && (
              <button
                type="button"
                onClick={clearAll}
                className="text-xs font-medium text-amber hover:underline"
              >
                Reset
              </button>
            )}
          </div>
          <div className="space-y-2.5">
            <label className="block">
              <span className="label">Platform</span>
              <select
                className="field text-xs"
                value={platform}
                onChange={(e) => set("platform", e.target.value)}
              >
                <option value="">All platforms</option>
                {platforms.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Play status</span>
              <select
                className="field text-xs"
                value={status}
                onChange={(e) => set("status", e.target.value)}
              >
                <option value="">Any status</option>
                {PLAY_STATUS_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Format</span>
              <select
                className="field text-xs"
                value={media}
                onChange={(e) => set("media", e.target.value)}
              >
                <option value="">Physical &amp; Digital</option>
                <option value="Physical">Physical</option>
                <option value="Digital">Digital</option>
              </select>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

export function ActiveFilterChips() {
  const router = useRouter();
  const sp = useSearchParams();

  const status = sp.get("status") ?? "";
  const media = sp.get("media") ?? "";
  const platform = sp.get("platform") ?? "";
  const statusLabel = PLAY_STATUS_OPTIONS.find((o) => o.value === status)?.label;

  if (!platform && !statusLabel && !media) return null;

  function set(key: string, value: string) {
    const p = new URLSearchParams(sp.toString());
    if (value) p.set(key, value);
    else p.delete(key);
    p.delete("page");
    const qs = p.toString();
    router.push(qs ? `/?${qs}` : "/");
  }

  function clearAll() {
    const p = new URLSearchParams(sp.toString());
    p.delete("status");
    p.delete("media");
    p.delete("platform");
    p.delete("page");
    const qs = p.toString();
    router.push(qs ? `/?${qs}` : "/");
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {platform && <FilterChip label={platform} onClear={() => set("platform", "")} />}
      {statusLabel && <FilterChip label={statusLabel} onClear={() => set("status", "")} />}
      {media && <FilterChip label={media} onClear={() => set("media", "")} />}
      <button
        type="button"
        onClick={clearAll}
        className="px-1.5 py-0.5 text-xs text-mute transition hover:text-parchment"
      >
        Clear all
      </button>
    </div>
  );
}

function FilterChip({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      className="inline-flex h-7 items-center gap-1 rounded-full border border-amber/35 bg-amber/10 px-2.5 text-xs font-medium text-amber transition hover:bg-amber/20"
    >
      <span className="max-w-[10rem] truncate">{label}</span>
      <X className="h-3 w-3" />
    </button>
  );
}
