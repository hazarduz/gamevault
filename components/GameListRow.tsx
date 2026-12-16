"use client";

import Link from "next/link";
import Image from "next/image";
import { Check, Clock, Trophy } from "lucide-react";
import { formatPlaytimeCompact } from "@/components/GameCard";

export interface GameListRowProps {
  id: string;
  title: string;
  platform: string;
  coverUrl: string | null;
  valueCibGbp: number | null;
  valueLooseGbp: number | null;
  format: string;
  playtimeMinutes?: number | null;
  trophies: { earned: number; total: number } | null;
  hltbMainHours: number | null;
  hltbCompletionistHours: number | null;
  selected: boolean;
  selectionActive: boolean;
  onToggleSelect: (shiftKey: boolean) => void;
}

export default function GameListRow({
  id,
  title,
  platform,
  coverUrl,
  valueCibGbp,
  valueLooseGbp,
  format,
  playtimeMinutes = null,
  trophies,
  hltbMainHours,
  hltbCompletionistHours,
  selected,
  selectionActive,
  onToggleSelect,
}: GameListRowProps) {
  const value = format === "Digital" ? null : valueCibGbp ?? valueLooseGbp;
  const hasHltb = hltbMainHours != null || hltbCompletionistHours != null;
  const playtime = formatPlaytimeCompact(playtimeMinutes);
  const pct =
    trophies && trophies.total > 0
      ? Math.min(100, Math.round((trophies.earned / trophies.total) * 100))
      : null;

  return (
    <Link
      href={`/games/${id}`}
      onClick={(e) => {
        if (selectionActive) {
          e.preventDefault();
          onToggleSelect(e.shiftKey);
        }
      }}
      className={`group flex select-none items-center gap-3 px-3.5 py-2.5 transition duration-150 hover:bg-ink-softer/70 ${
        selected ? "bg-amber/10" : ""
      }`}
    >
      <span
        role="checkbox"
        aria-checked={selected}
        aria-label={selected ? "Deselect game" : "Select game"}
        tabIndex={0}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onToggleSelect(e.shiftKey);
        }}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            onToggleSelect(e.shiftKey);
          }
        }}
        className={`flex h-5 w-5 flex-shrink-0 cursor-pointer items-center justify-center rounded border transition ${
          selected
            ? "border-amber bg-amber text-black"
            : "border-ink-line bg-ink-softer text-transparent hover:border-mute hover:text-mute"
        }`}
      >
        <Check className="h-3 w-3 stroke-[3]" />
      </span>

      <div className="relative h-12 w-9 flex-shrink-0 overflow-hidden rounded-md bg-ink-softer ring-1 ring-ink-line/60">
        {coverUrl && (
          <Image src={coverUrl} alt="" fill sizes="36px" className="object-cover" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-sm font-medium text-parchment transition-colors group-hover:text-amber">
          {title}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-mute">
          <span>{platform}</span>
          <span className="opacity-40">·</span>
          <span>{format}</span>
          {playtime && (
            <span className="inline-flex items-center gap-1 sm:hidden">
              <span className="opacity-40">·</span>
              <Clock className="h-3 w-3" />
              {playtime}
            </span>
          )}
          {trophies && (
            <span
              className={`inline-flex items-center gap-1 tabular-nums sm:hidden ${
                pct === 100 ? "font-semibold text-amber" : ""
              }`}
            >
              <span className="opacity-40">·</span>
              <Trophy className="h-3 w-3" />
              {trophies.earned}/{trophies.total}
            </span>
          )}
        </div>
      </div>

      {playtime && (
        <span
          className="hidden w-16 flex-shrink-0 items-center justify-end gap-1 tabular-nums text-xs text-mute sm:inline-flex"
          title="Total playtime"
        >
          <Clock className="h-3.5 w-3.5 opacity-70" />
          {playtime}
        </span>
      )}

      {trophies && (
        <div
          className="hidden w-28 flex-shrink-0 flex-col items-end gap-1 sm:flex"
          title={`${trophies.earned} of ${trophies.total} earned (${pct ?? 0}%)`}
        >
          <span
            className={`inline-flex items-center gap-1 tabular-nums text-xs ${
              pct === 100 ? "font-semibold text-amber" : "text-mute"
            }`}
          >
            <Trophy className="h-3 w-3" />
            {trophies.earned}/{trophies.total}
          </span>
          <div className="h-1 w-20 overflow-hidden rounded-full bg-ink-softer">
            <div
              className={`h-full rounded-full ${pct === 100 ? "bg-amber" : "bg-teal"}`}
              style={{ width: `${pct ?? 0}%` }}
            />
          </div>
        </div>
      )}

      <span
        className={`flex-shrink-0 text-right font-display text-sm font-bold tabular-nums text-amber ${
          value !== null ? "w-auto sm:w-16" : "hidden sm:inline sm:w-16"
        }`}
      >
        {value !== null ? `£${value.toFixed(2)}` : ""}
      </span>

      <span
        className="hidden w-24 flex-shrink-0 text-right tabular-nums text-xs text-mute lg:block"
        title={hasHltb ? "Main story / Completionist (HowLongToBeat)" : undefined}
      >
        {hasHltb
          ? [
              hltbMainHours != null ? `${hltbMainHours}h` : "—",
              hltbCompletionistHours != null ? `${hltbCompletionistHours}h` : null,
            ]
              .filter(Boolean)
              .join(" / ")
          : ""}
      </span>
    </Link>
  );
}
