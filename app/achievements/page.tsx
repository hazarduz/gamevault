import { redirect } from "next/navigation";
import Link from "next/link";
import { Trophy, Award, Sparkles, ExternalLink } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import { getUserPrefs } from "@/lib/prefs";
import { getPsnStats } from "@/lib/platform-stats";
import { TROPHY_TIER_COLORS, TROPHY_TIER_LABELS, type TrophyTier } from "@/lib/trophy-colors";
import { toHttps } from "@/lib/steam-achievements";
import AchievementsFilters from "@/components/AchievementsFilters";

export const dynamic = "force-dynamic";

type Kind = "trophy" | "achievement" | "retroachievement";

interface FeedItem {
  key: string;
  kind: Kind;
  name: string;
  iconUrl: string | null;
  earnedAt: string | null;
  tier: TrophyTier | null;
  points: number | null;
  rarityPct: number | null;
  game: { id: string; title: string; platform: string };
}

const KIND_LABELS: Record<Kind, string> = {
  trophy: "PSN Trophy",
  achievement: "Steam",
  retroachievement: "RetroAchievements",
};

const KIND_BADGE_COLOR: Record<Kind, string> = {
  trophy: "bg-sky-500/15 text-sky-400",
  achievement: "bg-ink-softer text-parchment",
  retroachievement: "bg-amber/15 text-amber",
};

export default async function AchievementsPage({
  searchParams,
}: {
  searchParams: { kind?: string; platform?: string };
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const kind = searchParams.kind?.trim();
  const platform = searchParams.platform?.trim() || undefined;
  const gameFilter = { userId: user.id, ...(platform ? { platform } : {}) };

  const [trophies, achievements, retroAchievements, platforms, prefs, psnStats] =
    await Promise.all([
      kind && kind !== "trophy"
        ? []
        : prisma.trophy.findMany({
            where: { earned: true, game: gameFilter },
            include: { game: { select: { id: true, title: true, platform: true } } },
            orderBy: { earnedAt: "desc" },
            take: 150,
          }),
      kind && kind !== "achievement"
        ? []
        : prisma.achievement.findMany({
            where: { earned: true, game: gameFilter },
            include: { game: { select: { id: true, title: true, platform: true } } },
            orderBy: { earnedAt: "desc" },
            take: 150,
          }),
      kind && kind !== "retroachievement"
        ? []
        : prisma.retroAchievement.findMany({
            where: { earned: true, game: gameFilter },
            include: { game: { select: { id: true, title: true, platform: true } } },
            orderBy: { earnedAt: "desc" },
            take: 150,
          }),
      prisma.game
        .findMany({ where: { userId: user.id }, select: { platform: true }, distinct: ["platform"] })
        .then((rows) => rows.map((r) => r.platform).sort()),
      getUserPrefs(user.id),
      getPsnStats(user.id).catch(() => null),
    ]);

  const feed: FeedItem[] = [
    ...trophies.map((t): FeedItem => ({
      key: `trophy-${t.id}`,
      kind: "trophy",
      name: t.name,
      iconUrl: t.iconUrl,
      earnedAt: t.earnedAt?.toISOString() ?? null,
      tier: t.type as TrophyTier,
      points: null,
      rarityPct: t.rarityPct,
      game: t.game,
    })),
    ...achievements.map((a): FeedItem => ({
      key: `achievement-${a.id}`,
      kind: "achievement",
      name: a.name,
      iconUrl: toHttps(a.iconUrl),
      earnedAt: a.earnedAt?.toISOString() ?? null,
      tier: null,
      points: null,
      rarityPct: a.globalPct,
      game: a.game,
    })),
    ...retroAchievements.map((r): FeedItem => ({
      key: `retro-${r.id}`,
      kind: "retroachievement",
      name: r.name,
      iconUrl: r.iconUrl,
      earnedAt: r.earnedAt?.toISOString() ?? null,
      tier: null,
      points: r.points,
      rarityPct: null,
      game: r.game,
    })),
  ]
    .sort((a, b) => (b.earnedAt ?? "").localeCompare(a.earnedAt ?? ""))
    .slice(0, 200);

  const [trophyTotal, achievementTotal, retroAchievementTotal] = await Promise.all([
    prisma.trophy.count({ where: { earned: true, game: { userId: user.id } } }),
    prisma.achievement.count({ where: { earned: true, game: { userId: user.id } } }),
    prisma.retroAchievement.count({ where: { earned: true, game: { userId: user.id } } }),
  ]);

  const raStats =
    prefs.raEnabled && prefs.raUsername && prefs.raApiKey
      ? await (async () => {
          const { getRaUserSummary } = await import("@/lib/retroachievements");
          return getRaUserSummary({
            raEnabled: prefs.raEnabled,
            raUsername: prefs.raUsername,
            raApiKey: prefs.raApiKey,
          }).catch(() => null);
        })()
      : null;

  const profileLinks = [
    prefs.steamProfileUrl ? { label: "Steam Profile", href: prefs.steamProfileUrl } : null,
    prefs.raUsername
      ? {
          label: "RetroAchievements",
          href: `https://retroachievements.org/user/${encodeURIComponent(prefs.raUsername)}`,
        }
      : null,
    prefs.exophaseUrl ? { label: "Exophase", href: prefs.exophaseUrl } : null,
    prefs.psnProfilesUrl ? { label: "PSNProfiles", href: prefs.psnProfilesUrl } : null,
  ].filter((l): l is { label: string; href: string } => l !== null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-parchment sm:text-3xl">
            Achievements &amp; Trophies
          </h1>
          <p className="mt-1 text-sm text-mute">
            {(trophyTotal + achievementTotal + retroAchievementTotal).toLocaleString()} unlocked
            across your synced libraries
          </p>
        </div>
        <AchievementsFilters platforms={platforms} />
      </div>

      {/* Fluid KPI grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard label="PSN Trophies" value={trophyTotal} icon={Trophy} />
        <StatCard label="Steam Achievements" value={achievementTotal} icon={Award} />
        <StatCard label="RetroAchievements" value={retroAchievementTotal} icon={Sparkles} />
        {psnStats && <StatCard label="PSN Level" value={psnStats.trophyLevel} icon={Trophy} accent />}
        {raStats && <StatCard label="RA Points" value={raStats.totalPoints} icon={Sparkles} accent />}
      </div>

      {profileLinks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-mute">External profiles:</span>
          {profileLinks.map((l) => (
            <a
              key={l.label}
              href={l.href}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary h-7 rounded-full px-3 text-xs"
            >
              <span>{l.label}</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          ))}
        </div>
      )}

      {feed.length === 0 ? (
        <div className="gv-surface px-6 py-16 text-center">
          <p className="font-display text-base font-semibold text-parchment">
            No unlocked achievements or trophies synced yet
          </p>
          <p className="mt-1.5 text-sm text-mute">
            Connect PlayStation, Steam, or RetroAchievements in{" "}
            <Link href="/settings?tab=connections" className="text-amber hover:underline">
              Settings
            </Link>{" "}
            to start tracking your unlocks.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 xl:grid-cols-2 2xl:grid-cols-3">
          {feed.map((item) => (
            <Link
              key={item.key}
              href={`/games/${item.game.id}`}
              className="gv-surface group flex items-center gap-2.5 px-3 py-2.5 transition hover:border-mute/70 hover:bg-ink-softer/70 sm:gap-3.5 sm:px-4 sm:py-3"
            >
              <div
                className={`relative h-10 w-10 flex-shrink-0 overflow-hidden rounded-lg border-2 bg-ink-softer sm:h-11 sm:w-11 ${
                  item.tier ? "" : "border-ink-line"
                }`}
                style={item.tier ? { borderColor: TROPHY_TIER_COLORS[item.tier] } : undefined}
              >
                {item.iconUrl && (
                  <img src={item.iconUrl} alt="" className="h-full w-full object-cover" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-sm font-medium text-parchment transition-colors group-hover:text-amber">
                  {item.name}
                </p>
                <p className="mt-0.5 truncate text-xs text-mute">
                  {item.game.title} · {item.game.platform}
                </p>
              </div>
              <div className="flex flex-shrink-0 flex-col items-end gap-1 text-right text-xs text-mute">
                <div className="flex items-center gap-1.5">
                  {item.rarityPct != null && (
                    <span className="tabular-nums text-[11px] text-mute">
                      {item.rarityPct.toFixed(1)}%
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${KIND_BADGE_COLOR[item.kind]}`}
                  >
                    {item.tier ? (
                      TROPHY_TIER_LABELS[item.tier]
                    ) : item.kind === "retroachievement" ? (
                      <>
                        <span className="sm:hidden">RA</span>
                        <span className="hidden sm:inline">{KIND_LABELS[item.kind]}</span>
                      </>
                    ) : (
                      KIND_LABELS[item.kind]
                    )}
                  </span>
                </div>
                <span className="text-[11px]">
                  {item.earnedAt ? new Date(item.earnedAt).toLocaleDateString() : "Earned"}
                  {item.points != null ? ` · ${item.points} pt${item.points === 1 ? "" : "s"}` : ""}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
  accent,
}: {
  label: string;
  value: number;
  icon: React.ComponentType<{ className?: string }>;
  accent?: boolean;
}) {
  return (
    <div className="gv-surface px-4 py-3.5">
      <div className="flex items-center justify-between">
        <span className="text-xs text-mute">{label}</span>
        <Icon className={`h-4 w-4 ${accent ? "text-amber" : "text-mute"}`} />
      </div>
      <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-parchment">
        {value.toLocaleString()}
      </p>
    </div>
  );
}
