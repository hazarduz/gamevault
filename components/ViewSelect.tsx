"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { LayoutGrid, Grid3x3, List } from "lucide-react";
import { VIEW_OPTIONS, DEFAULT_VIEW, type ViewMode } from "@/lib/view-mode";

export default function ViewSelect({ current }: { current: ViewMode }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  function setView(v: ViewMode) {
    const params = new URLSearchParams(searchParams.toString());
    if (v === DEFAULT_VIEW) params.delete("view");
    else params.set("view", v);
    const qs = params.toString();
    router.push(qs ? `/?${qs}` : "/");
  }

  return (
    <div className="inline-flex h-9 items-center gap-0.5 rounded-lg border border-ink-line bg-ink-soft/80 p-1">
      {VIEW_OPTIONS.map((o) => {
        const active = current === o.value;
        const Icon =
          o.value === "small" ? Grid3x3 : o.value === "list" ? List : LayoutGrid;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => setView(o.value)}
            aria-label={o.label}
            aria-pressed={active}
            title={o.label}
            className={`flex h-7 w-7 items-center justify-center rounded-md transition ${
              active
                ? "bg-amber/15 text-amber shadow-xs"
                : "text-mute hover:bg-ink-softer hover:text-parchment"
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
}
