"use client";

import Link from "next/link";
import Image from "next/image";
import { Clock, Trophy, Check } from "lucide-react";
import { pickScoreBand, type ScoreBand } from "@/lib/score-badge";
import type { PlayStatus } from "@/lib/play-status";
import StatusMark from "@/components/StatusMark";
import MediaIcon from "@/components/MediaIcon";
import PlatformIcon from "@/components/PlatformIcon";

interface GameCardProps {
  id: string;
  title: string;
  platform: string;
  coverUrl: string | null;
  valueCibGbp?: number | null;
  valueLooseGbp?: number | null;
  score?: number | null;
  scoreBadgeEnabled?: boolean;
  scoreBands?: ScoreBand[];
  playStatus?: string;
  statusBadgeEnabled?: boolean;
  statusColors?: Record<PlayStatus, string>;
  dimCompleted?: boolean;
  dimPlayedPreviously?: boolean;
  dimStrength?: number;
  format?: string;
  playtimeMinutes?: number | null;
  trophies?: { earned: number; total: number; source?: "psn" | "steam" | "ra" } | null;
  compact?: boolean;
  selectable?: boolean;
  selected?: boolean;
  selectionActive?: boolean;
  onToggleSelect?: (shiftKey: boolean) => void;
  wishlist?: boolean;
  playlist?: boolean;
  releaseDate?: string | null;
}

export function formatPlaytimeCompact(minutes: number | null | undefined): string | null {
  if (!minutes || minutes <= 0) return null;
  if (minutes < 60) return `${minutes}m`;
  const hours = minutes / 60;
  return hours < 10 ? `${hours.toFixed(1)}h` : `${Math.round(hours)}h`;
}

export default function GameCard({
  id,
  title,
  platform,
  coverUrl,
  valueCibGbp = null,
  valueLooseGbp = null,
  score = null,
  scoreBadgeEnabled = false,
  scoreBands = [],
  playStatus = "unplayed",
  statusBadgeEnabled = false,
  statusColors,
  dimCompleted = false,
  dimPlayedPreviously = false,
  dimStrength = 70,
  format = "Physical",
  playtimeMinutes = null,
  trophies = null,
  compact = false,
  selectable = false,
  selected = false,
  selectionActive = false,
  onToggleSelect,
  wishlist = false,
  playlist = false,
  releaseDate = null,
}: GameCardProps) {
  const minimal = wishlist || playlist;
  const value = format === "Digital" ? null : valueCibGbp ?? valueLooseGbp;
  const band = !minimal && scoreBadgeEnabled ? pickScoreBand(score, scoreBands) : null;
  const dimmed =
    !minimal &&
    ((dimCompleted && (playStatus === "completed" || playStatus === "platinum")) ||
      (dimPlayedPreviously && playStatus === "played_previously"));

  const playtimeLabel = !minimal ? formatPlaytimeCompact(playtimeMinutes) : null;
  const trophyPct =
    trophies && trophies.total > 0
      ? Math.min(100, Math.round((trophies.earned / trophies.total) * 100))
      : null;

  const releaseLabel = (() => {
    if (!minimal) return null;
    if (!releaseDate) return "Release TBA";
    const d = new Date(releaseDate);
    if (Number.isNaN(d.getTime())) return "Release TBA";
    return d.getTime() <= Date.now()
      ? "Out now"
      : d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  })();

  return (
    <Link
      href={`/games/${id}`}
      onClick={(e) => {
        if (selectable && selectionActive) {
          e.preventDefault();
          onToggleSelect?.(e.shiftKey);
        }
      }}
      className={`gv-card-interactive group flex flex-col overflow-hidden ${
        selectable ? "select-none" : ""
      } ${selected ? "!border-amber ring-2 ring-amber/70" : ""}`}
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden bg-ink-softer">
        {coverUrl ? (
          <Image
            src={coverUrl}
            alt={title}
            fill
            sizes="(max-width: 640px) 45vw, (max-width: 1024px) 25vw, 220px"
            className="object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
          />
        ) : (
          <div
            className={`flex h-full flex-col items-center justify-center bg-gradient-to-br from-ink-softer to-ink p-4 text-center transition-opacity ${
              dimmed ? "opacity-60 group-hover:opacity-90" : ""
            }`}
          >
            <span className="font-display text-sm font-semibold leading-snug text-parchment/85 line-clamp-3">
              {title}
            </span>
            <span className="mt-1.5 text-[10px] uppercase tracking-wider text-mute">
              {platform}
            </span>
          </div>
        )}

        {/* Subtle bottom scrim over cover art so bottom corner badges remain legible */}
        {!minimal && coverUrl && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 via-black/20 to-transparent" />
        )}

        {dimmed && coverUrl && (
          <div
            className="pointer-events-none absolute inset-0 transition-opacity duration-200 group-hover:opacity-60"
            style={{
              backgroundColor: `rgba(0,0,0,${Math.min(95, Math.max(0, dimStrength)) / 100})`,
            }}
          />
        )}

        {/* Platform emblem (swaps cleanly to selection checkbox on hover/active select) */}
        <div
          className={`absolute left-2 top-2 transition-opacity duration-150 ${
            selectable && (selected || selectionActive)
              ? "opacity-0"
              : selectable
              ? "group-hover:opacity-0"
              : ""
          }`}
        >
          <PlatformIcon platform={platform} />
        </div>

        {selectable && (
          <span
            role="checkbox"
            aria-checked={selected}
            aria-label={selected ? "Deselect game" : "Select game"}
            tabIndex={0}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleSelect?.(e.shiftKey);
            }}
            onKeyDown={(e) => {
              if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                onToggleSelect?.(e.shiftKey);
              }
            }}
            className={`absolute left-2 top-2 z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-md ring-1 backdrop-blur-sm transition ${
              selected
                ? "bg-amber text-black ring-amber"
                : "bg-black/55 text-transparent ring-white/50 hover:text-white/90"
            } ${
              selected || selectionActive ? "opacity-100" : "opacity-0 group-hover:opacity-100"
            }`}
          >
            <Check className="h-3.5 w-3.5 stroke-[3]" />
          </span>
        )}

        {wishlist && (
          <span className="absolute right-2 top-2 rounded-full bg-amber px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-wide text-black shadow">
            Wishlist
          </span>
        )}
        {playlist && !wishlist && (
          <span className="absolute right-2 top-2 rounded-full bg-teal px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-wide text-black shadow">
            Play List
          </span>
        )}

        {band && score !== null && (
          <span
            className={`absolute right-2 top-2 flex items-center justify-center rounded-full font-display font-bold shadow-md ring-1 ring-black/25 ${
              compact ? "h-7 w-7 text-[10px]" : "h-8 w-8 text-xs"
            }`}
            style={{ backgroundColor: band.bg, color: band.fg }}
            title={`IGDB score ${Math.round(score)}`}
          >
            {Math.round(score)}
          </span>
        )}

        {!minimal && statusBadgeEnabled && statusColors && (
          <div className="absolute bottom-2 left-2">
            <StatusMark status={playStatus} colors={statusColors} idSuffix={id} />
          </div>
        )}

        {!minimal && (
          <div className="absolute bottom-2 right-2">
            <MediaIcon platform={platform} format={format} />
          </div>
        )}
      </div>

      {/* Slim completion progress accent strip right under the cover */}
      {!minimal && trophyPct !== null && (
        <div
          className="h-1 w-full bg-ink-softer"
          title={`${trophies!.earned} of ${trophies!.total} (${trophyPct}%)`}
        >
          <div
            className={`h-full transition-all duration-300 ${
              trophyPct === 100 ? "bg-amber" : "bg-teal"
            }`}
            style={{ width: `${trophyPct}%` }}
          />
        </div>
      )}

      <div className={`flex flex-1 flex-col gap-1.5 ${compact ? "p-2" : "p-3"}`}>
        <h3
          className={`line-clamp-2 font-display font-medium leading-snug text-parchment transition-colors group-hover:text-amber ${
            compact ? "text-xs" : "text-sm"
          }`}
        >
          {title}
        </h3>

        {minimal ? (
          <p className="mt-auto pt-1 text-xs text-mute">
            {playlist && !wishlist ? platform : releaseLabel}
          </p>
        ) : (
          (value !== null || trophies || playtimeLabel) && (
            <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-1">
              {value !== null ? (
                <span
                  className={`font-display font-bold tabular-nums text-amber ${
                    compact ? "text-xs" : "text-sm"
                  }`}
                >
                  £{value.toFixed(2)}
                </span>
              ) : playtimeLabel ? (
                <span
                  className="inline-flex items-center gap-1 tabular-nums text-[11px] text-mute"
                  title="Total playtime"
                >
                  <Clock className="h-3 w-3 opacity-75" />
                  {playtimeLabel}
                </span>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                {value !== null && playtimeLabel && !compact && (
                  <span
                    className="inline-flex items-center gap-0.5 tabular-nums text-[11px] text-mute"
                    title="Total playtime"
                  >
                    <Clock className="h-3 w-3 opacity-75" />
                    {playtimeLabel}
                  </span>
                )}
                {trophies && (
                  <span
                    className={`inline-flex flex-shrink-0 items-center gap-1 tabular-nums text-[11px] ${
                      trophyPct === 100 ? "font-semibold text-amber" : "text-mute"
                    }`}
                    title={`${trophies.earned} of ${trophies.total} earned`}
                  >
                    <Trophy className="h-3 w-3" />
                    {trophies.earned}/{trophies.total}
                  </span>
                )}
              </div>
            </div>
          )
        )}
      </div>
    </Link>
  );
}
