"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Library,
  Trophy,
  Gift,
  Compass,
  Dices,
  Sparkles,
  Calendar,
  Gamepad2,
  ListChecks,
  Heart,
  Settings,
  Plus,
  Menu,
  X,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
} from "lucide-react";
import Logo from "@/components/Logo";
import { useTheme } from "@/components/ThemeProvider";

interface PlatformCount {
  platform: string;
  count: number;
}

const DISCOVER_PATHS = ["/discover", "/indie", "/picker", "/calendar"];

export default function Sidebar() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activePlatform = pathname === "/" ? searchParams.get("platform") : null;
  const { resolved, setTheme } = useTheme();

  const [platforms, setPlatforms] = useState<PlatformCount[]>([]);
  const [platformsOpen, setPlatformsOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(() =>
    DISCOVER_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const isAuthPage = pathname === "/login" || pathname.startsWith("/invite/");

  // Initialize collapsed rail on medium/split-screen viewports or saved preference.
  useEffect(() => {
    const saved = localStorage.getItem("gv-sidebar-collapsed");
    if (saved === "true") {
      setCollapsed(true);
      document.documentElement.setAttribute("data-sidebar-collapsed", "true");
    } else if (saved === null && window.innerWidth >= 768 && window.innerWidth < 1180) {
      setCollapsed(true);
      document.documentElement.setAttribute("data-sidebar-collapsed", "true");
    }
  }, []);

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("gv-sidebar-collapsed", String(next));
      document.documentElement.setAttribute("data-sidebar-collapsed", String(next));
      return next;
    });
  }

  useEffect(() => {
    if (isAuthPage) return;
    fetch("/api/platforms")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => Array.isArray(d) && setPlatforms(d))
      .catch(() => {});
  }, [pathname, isAuthPage]);

  useEffect(() => setMobileOpen(false), [pathname, activePlatform]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileOpen]);

  if (isAuthPage) return null;

  const totalGames = platforms.reduce((s, p) => s + p.count, 0);

  const renderNav = (isCompact: boolean) => (
    <nav className="flex flex-col gap-1 text-sm">
      <NavItem
        href="/"
        label="Collection"
        icon={Library}
        active={pathname === "/" && !activePlatform}
        compact={isCompact}
        badge={totalGames > 0 ? totalGames : undefined}
      />
      <NavItem
        href="/achievements"
        label="Achievements"
        icon={Trophy}
        active={pathname.startsWith("/achievements")}
        compact={isCompact}
      />
      <NavItem
        href="/playlist"
        label="Play List"
        icon={ListChecks}
        active={pathname.startsWith("/playlist")}
        compact={isCompact}
      />
      <NavItem
        href="/wishlist"
        label="Wishlist"
        icon={Heart}
        active={pathname.startsWith("/wishlist")}
        compact={isCompact}
      />
      <NavItem
        href="/free"
        label="Currently Free"
        icon={Gift}
        active={pathname.startsWith("/free")}
        compact={isCompact}
      />

      <div className="my-1.5 border-t border-ink-line/70" />

      {/* Discover group */}
      {isCompact ? (
        <NavItem
          href="/discover"
          label="Discover"
          icon={Compass}
          active={DISCOVER_PATHS.some((p) => pathname.startsWith(p))}
          compact
        />
      ) : (
        <>
          <button
            type="button"
            onClick={() => setDiscoverOpen((v) => !v)}
            className="flex items-center justify-between rounded-lg px-3 py-2 text-left text-mute transition hover:bg-ink-softer hover:text-parchment"
          >
            <span className="flex items-center gap-2.5">
              <Compass className="h-4 w-4 flex-shrink-0" />
              <span>Discover</span>
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                discoverOpen ? "rotate-90" : ""
              }`}
            />
          </button>
          {discoverOpen && (
            <div className="mb-1 ml-4 flex flex-col gap-0.5 border-l border-ink-line pl-2.5">
              <SubItem
                href="/discover"
                label="Recommended"
                icon={Compass}
                active={pathname === "/discover"}
              />
              <SubItem
                href="/picker"
                label="Game Picker"
                icon={Dices}
                active={pathname.startsWith("/picker")}
              />
              <SubItem
                href="/indie"
                label="Indie Gems"
                icon={Sparkles}
                active={pathname.startsWith("/indie")}
              />
              <SubItem
                href="/calendar"
                label="Release Calendar"
                icon={Calendar}
                active={pathname.startsWith("/calendar")}
              />
            </div>
          )}
        </>
      )}

      {/* Platforms filter group */}
      {!isCompact && (
        <>
          <button
            type="button"
            onClick={() => setPlatformsOpen((v) => !v)}
            className="flex items-center justify-between rounded-lg px-3 py-2 text-left text-mute transition hover:bg-ink-softer hover:text-parchment"
          >
            <span className="flex items-center gap-2.5">
              <Gamepad2 className="h-4 w-4 flex-shrink-0" />
              <span>Platforms</span>
            </span>
            <ChevronRight
              className={`h-3.5 w-3.5 transition-transform duration-200 ${
                platformsOpen || !!activePlatform ? "rotate-90" : ""
              }`}
            />
          </button>
          {(platformsOpen || !!activePlatform) && (
            <div className="mb-1 ml-4 flex max-h-60 flex-col gap-0.5 overflow-y-auto border-l border-ink-line pl-2.5">
              {platforms.length === 0 ? (
                <span className="px-2 py-1 text-xs text-mute">No platforms yet</span>
              ) : (
                platforms.map((p) => {
                  const isCurrent = activePlatform === p.platform;
                  return (
                    <Link
                      key={p.platform}
                      href={`/?platform=${encodeURIComponent(p.platform)}`}
                      className={`flex items-center justify-between rounded-md px-2 py-1.5 text-xs transition ${
                        isCurrent
                          ? "bg-amber/15 font-medium text-amber"
                          : "text-mute hover:bg-ink-softer hover:text-parchment"
                      }`}
                    >
                      <span className="truncate">{p.platform}</span>
                      <span className="ml-2 shrink-0 tabular-nums text-[10px] opacity-75">
                        {p.count}
                      </span>
                    </Link>
                  );
                })
              )}
            </div>
          )}
        </>
      )}

      <div className="my-1.5 border-t border-ink-line/70" />

      <NavItem
        href="/settings"
        label="Settings"
        icon={Settings}
        active={pathname.startsWith("/settings")}
        compact={isCompact}
      />
    </nav>
  );

  return (
    <>
      {/* Desktop & Split-screen Rail (md+) */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-ink-line bg-ink-soft/90 backdrop-blur-md transition-[width] duration-200 md:flex ${
          collapsed ? "w-[4.5rem] px-2.5 py-4" : "w-60 px-3.5 py-5"
        }`}
      >
        {/* Brand */}
        <div
          className={`flex items-center ${
            collapsed ? "justify-center" : "justify-between px-1.5"
          }`}
        >
          <Link href="/" className="flex items-center gap-2.5" title="GameVault">
            <Logo size={28} />
            {!collapsed && (
              <span className="font-display text-lg font-bold tracking-tight text-parchment">
                Game<span className="text-amber">Vault</span>
              </span>
            )}
          </Link>
        </div>

        {/* Primary CTA */}
        <Link
          href="/games/add"
          title="Add a game"
          className={`btn-primary mt-4 ${collapsed ? "h-10 w-10 self-center p-0" : "w-full"}`}
        >
          <Plus className="h-4 w-4 flex-shrink-0" />
          {!collapsed && <span>Add a game</span>}
        </Link>

        {/* Scrollable Navigation */}
        <div className="mt-5 flex-1 overflow-y-auto overflow-x-hidden pr-0.5">
          {renderNav(collapsed)}
        </div>

        {/* Footer utilities: Theme toggle + Collapse rail */}
        <div
          className={`mt-3 flex items-center border-t border-ink-line/80 pt-3 ${
            collapsed ? "flex-col gap-2" : "justify-between gap-2"
          }`}
        >
          <button
            type="button"
            onClick={() => setTheme(resolved === "dark" ? "light" : "dark")}
            className="btn-ghost h-9 px-2.5 text-xs"
            title={`Switch to ${resolved === "dark" ? "light" : "dark"} theme`}
            aria-label="Toggle color theme"
          >
            {resolved === "dark" ? (
              <Sun className="h-4 w-4 text-amber" />
            ) : (
              <Moon className="h-4 w-4 text-amber" />
            )}
            {!collapsed && <span>{resolved === "dark" ? "Light" : "Dark"}</span>}
          </button>

          <button
            type="button"
            onClick={toggleCollapsed}
            className="btn-ghost h-9 w-9 p-0"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>
      </aside>

      {/* Mobile & Narrow Tab Top Bar (< md) */}
      <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center justify-between border-b border-ink-line bg-ink-soft/90 px-4 backdrop-blur-md md:hidden">
        <Link href="/" className="flex items-center gap-2">
          <Logo size={24} />
          <span className="font-display text-base font-bold tracking-tight text-parchment">
            Game<span className="text-amber">Vault</span>
          </span>
        </Link>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTheme(resolved === "dark" ? "light" : "dark")}
            className="btn-ghost h-9 w-9 p-0"
            aria-label="Toggle color theme"
          >
            {resolved === "dark" ? (
              <Sun className="h-4 w-4 text-amber" />
            ) : (
              <Moon className="h-4 w-4 text-amber" />
            )}
          </button>
          <Link href="/games/add" className="btn-primary h-9 px-3 text-xs">
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle menu"
            className="btn-secondary h-9 w-9 p-0"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col border-r border-ink-line bg-ink-soft p-4 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <Link href="/" className="flex items-center gap-2">
                <Logo size={24} />
                <span className="font-display text-base font-bold text-parchment">
                  Game<span className="text-amber">Vault</span>
                </span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="btn-ghost h-8 w-8 p-0"
                aria-label="Close menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderNav(false)}</div>
          </div>
        </div>
      )}
    </>
  );
}

function NavItem({
  href,
  label,
  icon: Icon,
  active,
  compact,
  badge,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  compact: boolean;
  badge?: number;
}) {
  return (
    <Link
      href={href}
      title={compact ? label : undefined}
      className={`group flex items-center rounded-lg transition duration-150 ${
        compact ? "h-10 w-10 justify-center self-center p-0" : "justify-between px-3 py-2"
      } ${
        active
          ? "bg-amber/15 font-medium text-amber"
          : "text-mute hover:bg-ink-softer hover:text-parchment"
      }`}
    >
      <span className="flex items-center gap-2.5 truncate">
        <Icon className={`h-4 w-4 flex-shrink-0 ${active ? "text-amber" : ""}`} />
        {!compact && <span className="truncate">{label}</span>}
      </span>
      {!compact && badge !== undefined && (
        <span
          className={`ml-2 rounded-full px-1.5 py-0.5 tabular-nums text-[10px] font-medium ${
            active ? "bg-amber/20 text-amber" : "bg-ink-softer text-mute"
          }`}
        >
          {badge}
        </span>
      )}
    </Link>
  );
}

function SubItem({
  href,
  label,
  icon: Icon,
  active,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition ${
        active
          ? "bg-amber/15 font-medium text-amber"
          : "text-mute hover:bg-ink-softer hover:text-parchment"
      }`}
    >
      <Icon className="h-3.5 w-3.5 flex-shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}
