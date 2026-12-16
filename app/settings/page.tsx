"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Plug,
  Gamepad2,
  Trophy,
  Palette,
  User,
  Shield,
  Sun,
  Moon,
  Monitor,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  LogOut,
  Download,
  Upload,
  Users,
  Trash2,
  Copy,
  Clock,
  ExternalLink,
} from "lucide-react";
import { DEFAULT_SCORE_BANDS, type ScoreBand } from "@/lib/score-badge";
import {
  DEFAULT_STATUS_COLORS,
  PLAY_STATUS_OPTIONS,
  type PlayStatus,
} from "@/lib/play-status";
import StatusMark from "@/components/StatusMark";
import SteamImport from "@/components/SteamImport";
import SteamAchievements from "@/components/SteamAchievements";
import RetroAchievements from "@/components/RetroAchievements";
import PsnSync from "@/components/PsnSync";
import UpdatesPanel from "@/components/UpdatesPanel";
import { useTheme, type ThemeChoice } from "@/components/ThemeProvider";
import { useSync } from "@/components/SyncProvider";

interface Prefs {
  theme: ThemeChoice;
  scoreBadgeEnabled: boolean;
  scoreBadgeBands: ScoreBand[];
  statusBadgeEnabled: boolean;
  statusColors: Record<PlayStatus, string>;
  dimCompleted: boolean;
  dimPlayedPreviously: boolean;
  dimStrength: number;
  psnEnabled: boolean;
  psnOnlineId: string;
  hasPsnNpsso: boolean;
  psnAvatarUrl: string | null;
  psnLastConnectedAt: string | null;
  psnLastError: string | null;
  steamId: string;
  steamId64: string | null;
  steamPersonaName: string | null;
  steamAvatarUrl: string | null;
  steamLevel: number | null;
  steamLastConnectedAt: string | null;
  steamLastError: string | null;
  raEnabled: boolean;
  raUsername: string;
  hasRaApiKey: boolean;
  exophaseUrl: string;
  psnProfilesUrl: string;
}

interface Instance {
  isAdmin: boolean;
  igdbEnabled: boolean;
  twitchClientId: string;
  hasTwitchClientIdFromEnv?: boolean;
  hasTwitchClientSecret: boolean;
  twitchClientSecretFromEnv?: boolean;
  hltbEnabled: boolean;
  freeGamesEnabled: boolean;
  freeGamesTtlHours: number;
  steamImportEnabled: boolean;
  hasSteamApiKey: boolean;
  hasSteamGridDbApiKey: boolean;
  sharedPsnEnabled: boolean;
  hasSharedPsnNpsso: boolean;
  sharedPsnLastError: string | null;
  priceChartingEnabled: boolean;
  currencyApiUrl: string;
}

interface UserRow {
  id: string;
  username: string;
  role: string;
  pending: boolean;
  inviteToken: string | null;
  inviteExpired: boolean;
}

type SettingsTab =
  | "connections"
  | "playstation"
  | "steam"
  | "retro"
  | "display"
  | "account"
  | "admin";

function SettingsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { theme, setTheme } = useTheme();
  const { startSync, activeJob, recentJobs } = useSync();

  const initialTabParam = (searchParams.get("tab") as SettingsTab | null) ?? "connections";
  const [tab, setTab] = useState<SettingsTab>(initialTabParam);

  const steamConnectedFlag = searchParams.get("steam") === "connected";
  const steamErrorParam = searchParams.get("steam_error");
  const openidBanner = steamConnectedFlag
    ? { ok: true, text: "Steam account linked via Steam OpenID! Click Test Connection to verify Game Details privacy." }
    : steamErrorParam
    ? { ok: false, text: steamErrorParam }
    : null;

  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [instance, setInstance] = useState<Instance | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [twitchClientIdInput, setTwitchClientIdInput] = useState("");
  const [twitchSecretInput, setTwitchSecretInput] = useState("");
  const [igdbTesting, setIgdbTesting] = useState(false);
  const [igdbTestResult, setIgdbTestResult] = useState<{
    ok: boolean;
    igdbEnabled?: boolean;
    clientIdPreview?: string | null;
    clientIdSource?: string;
    clientSecretSource?: string;
    sampleGame?: string | null;
    error?: string;
  } | null>(null);
  const [steamKeyInput, setSteamKeyInput] = useState("");
  const [steamGridDbKeyInput, setSteamGridDbKeyInput] = useState("");
  const [sharedPsnNpssoInput, setSharedPsnNpssoInput] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [accountMsg, setAccountMsg] = useState<string | null>(null);
  const [accountSaving, setAccountSaving] = useState(false);

  const [bands, setBands] = useState<ScoreBand[]>([]);
  const [statusColors, setStatusColors] = useState<Record<PlayStatus, string>>(
    DEFAULT_STATUS_COLORS
  );
  const [dimStrength, setDimStrength] = useState(70);

  const [users, setUsers] = useState<UserRow[]>([]);
  const [newUserName, setNewUserName] = useState("");
  const [usersMsg, setUsersMsg] = useState<string | null>(null);

  const [importFile, setImportFile] = useState<File | null>(null);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [instImportFile, setInstImportFile] = useState<File | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  useEffect(() => {
    const param = searchParams.get("tab") as SettingsTab | null;
    if (param) setTab(param);
  }, [searchParams]);

  useEffect(() => {
    fetch("/api/prefs").then((r) => r.json()).then(setPrefs);
    fetch("/api/settings").then((r) => r.json()).then(setInstance);
  }, []);

  useEffect(() => {
    if (prefs) {
      setBands(prefs.scoreBadgeBands);
      setStatusColors(prefs.statusColors);
      setDimStrength(prefs.dimStrength);
    }
  }, [prefs]);

  useEffect(() => {
    if (instance) {
      setTwitchClientIdInput(instance.twitchClientId ?? "");
    }
  }, [instance]);

  useEffect(() => {
    if (instance?.isAdmin) loadUsers();
  }, [instance?.isAdmin]);

  function selectTab(next: SettingsTab) {
    setTab(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    params.delete("steam");
    params.delete("steam_error");
    router.replace(`/settings?${params.toString()}`, { scroll: false });
  }

  async function savePrefs(
    patch: Partial<Prefs> & { psnNpsso?: string; clearPsnNpsso?: boolean; raApiKey?: string }
  ) {
    setStatusMsg(null);
    const res = await fetch("/api/prefs", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (data.error) {
      setStatusMsg(data.error);
      return;
    }
    setPrefs(data);
    setStatusMsg("Saved.");
  }

  async function saveInstance(
    patch: Partial<Instance> & {
      twitchClientSecret?: string;
      steamApiKey?: string;
      steamGridDbApiKey?: string;
      sharedPsnNpsso?: string;
      clearSharedPsnNpsso?: boolean;
    }
  ) {
    setStatusMsg(null);
    const res = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (data.error) {
      setStatusMsg(data.error);
      return;
    }
    setInstance(data);
    setTwitchSecretInput("");
    setSteamKeyInput("");
    setSteamGridDbKeyInput("");
    setSharedPsnNpssoInput("");
    setStatusMsg("Saved.");
  }

  async function testIgdb() {
    setIgdbTesting(true);
    setIgdbTestResult(null);
    try {
      // Save any pending credential edits before testing so we test what's on screen.
      const pendingPatch: { twitchClientId?: string; twitchClientSecret?: string } = {};
      if (instance && twitchClientIdInput.trim() !== (instance.twitchClientId ?? "").trim()) {
        pendingPatch.twitchClientId = twitchClientIdInput.trim();
      }
      if (twitchSecretInput.trim()) {
        pendingPatch.twitchClientSecret = twitchSecretInput.trim();
      }
      if (Object.keys(pendingPatch).length > 0) {
        await saveInstance(pendingPatch);
      }

      const res = await fetch("/api/igdb/test", { method: "POST" });
      const data = await res.json();
      setIgdbTestResult(
        res.ok ? data : { ok: false, error: data?.error ?? `HTTP ${res.status}` }
      );
    } catch (e: any) {
      setIgdbTestResult({ ok: false, error: e?.message || "IGDB test request failed." });
    } finally {
      setIgdbTesting(false);
    }
  }

  function updateBand(i: number, patch: Partial<ScoreBand>) {
    setBands((bs) => bs.map((b, idx) => (idx === i ? { ...b, ...patch } : b)));
  }
  function removeBand(i: number) {
    setBands((bs) => bs.filter((_, idx) => idx !== i));
  }
  function addBand() {
    setBands((bs) => [...bs, { min: 0, max: 100, bg: "#000000", fg: "#ffffff" }]);
  }
  function resetBands() {
    setBands(DEFAULT_SCORE_BANDS);
    savePrefs({ scoreBadgeBands: DEFAULT_SCORE_BANDS });
  }
  function updateStatusColor(key: PlayStatus, hex: string) {
    setStatusColors((c) => ({ ...c, [key]: hex }));
  }
  function resetStatusColors() {
    setStatusColors(DEFAULT_STATUS_COLORS);
    savePrefs({ statusColors: DEFAULT_STATUS_COLORS });
  }

  async function loadUsers() {
    const res = await fetch("/api/admin/users");
    if (res.ok) setUsers(await res.json());
  }
  async function inviteUser() {
    const username = newUserName.trim();
    if (!username) return;
    setUsersMsg(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    const data = await res.json();
    if (!res.ok) {
      setUsersMsg(data.error ?? "Couldn't create the invite.");
      return;
    }
    setNewUserName("");
    await loadUsers();
    await copyLink(data.inviteUrl);
    setUsersMsg(`Invite link for "${username}" copied to clipboard.`);
  }
  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Copy this invite link:", url);
    }
  }
  async function regenInvite(id: string) {
    const res = await fetch(`/api/admin/users/${id}`, { method: "PATCH" });
    const data = await res.json();
    if (res.ok) {
      await copyLink(data.inviteUrl);
      setUsersMsg("New invite link copied to clipboard.");
      await loadUsers();
    } else {
      setUsersMsg(data.error ?? "Couldn't regenerate link.");
    }
  }
  async function deleteUser(u: UserRow) {
    if (!confirm(`Delete "${u.username}" and all their games?`)) return;
    const res = await fetch(`/api/admin/users/${u.id}`, { method: "DELETE" });
    if (res.ok) {
      setUsersMsg(`Deleted "${u.username}".`);
      await loadUsers();
    } else {
      const data = await res.json();
      setUsersMsg(data.error ?? "Couldn't delete user.");
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function handleAccountSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAccountMsg(null);
    setAccountSaving(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newUsername: newUsername || undefined,
          newPassword: newPassword || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setAccountMsg("Account updated.");
      setCurrentPassword("");
      setNewUsername("");
      setNewPassword("");
    } catch (e: any) {
      setAccountMsg(e.message);
    } finally {
      setAccountSaving(false);
    }
  }

  async function runImport() {
    if (!importFile) return;
    if (
      importMode === "replace" &&
      !confirm("Replace deletes ALL your current games first, then imports. Continue?")
    )
      return;
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      let data: unknown;
      try {
        data = JSON.parse(await importFile.text());
      } catch {
        throw new Error("That file isn't valid JSON.");
      }
      const res = await fetch("/api/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: importMode, data }),
      });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error ?? "Import failed.");
      setBackupMsg(
        `Imported ${r.imported} game${r.imported === 1 ? "" : "s"}` +
          (r.skipped ? `, skipped ${r.skipped} already present.` : ".")
      );
      fetch("/api/prefs").then((x) => x.json()).then(setPrefs);
    } catch (e: any) {
      setBackupMsg(e.message);
    } finally {
      setBackupBusy(false);
    }
  }

  async function runInstanceRestore() {
    if (!instImportFile) return;
    if (
      !confirm(
        "This wipes EVERY account, all their games, and instance settings, then restores from the file. Continue?"
      )
    )
      return;
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      let data: unknown;
      try {
        data = JSON.parse(await instImportFile.text());
      } catch {
        throw new Error("That file isn't valid JSON.");
      }
      const res = await fetch("/api/admin/backup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ data }),
      });
      const r = await res.json();
      if (!res.ok) throw new Error(r.error ?? "Restore failed.");
      setBackupMsg(`Restored ${r.users} account(s) and ${r.games} game(s). Signing you out…`);
      setTimeout(() => window.location.assign("/login"), 1200);
    } catch (e: any) {
      setBackupMsg(e.message);
      setBackupBusy(false);
    }
  }

  if (!prefs || !instance) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-44 animate-pulse rounded-lg bg-ink-softer" />
        <div className="h-64 animate-pulse rounded-card bg-ink-soft" />
      </div>
    );
  }

  const sharedPsnAvailable = instance.sharedPsnEnabled && instance.hasSharedPsnNpsso;
  const psnReady =
    prefs.psnEnabled &&
    (prefs.hasPsnNpsso || (sharedPsnAvailable && !!prefs.psnOnlineId));
  const steamReady =
    instance.steamImportEnabled && instance.hasSteamApiKey && !!prefs.steamId;
  const raReady = prefs.raEnabled && !!prefs.raUsername && prefs.hasRaApiKey;

  const tabs: { id: SettingsTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: "connections", label: "Overview", icon: Plug },
    { id: "playstation", label: "PlayStation", icon: Gamepad2 },
    { id: "steam", label: "Steam", icon: Gamepad2 },
    { id: "retro", label: "Retro & Links", icon: Trophy },
    { id: "display", label: "Display & Theme", icon: Palette },
    { id: "account", label: "Account & Backup", icon: User },
    ...(instance.isAdmin ? [{ id: "admin" as const, label: "Site Admin", icon: Shield }] : []),
  ];

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-parchment sm:text-3xl">
            Settings
          </h1>
          <p className="mt-1 text-sm text-mute">
            Manage connected services, background syncing, appearance, and account preferences.
          </p>
        </div>
        {statusMsg && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber/35 bg-amber/10 px-3 py-1 text-xs font-medium text-amber">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {statusMsg}
          </span>
        )}
      </div>

      {/* Responsive Workspace Shell: horizontal pill bar on narrow screens, sticky side-nav on lg+ */}
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <nav
          aria-label="Settings sections"
          className="flex gap-1.5 overflow-x-auto pb-1 lg:sticky lg:top-6 lg:w-56 lg:flex-shrink-0 lg:flex-col lg:overflow-visible lg:pb-0"
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => selectTab(t.id)}
                className={`flex flex-shrink-0 items-center gap-2.5 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-amber/15 text-amber"
                    : "text-mute hover:bg-ink-soft hover:text-parchment"
                }`}
              >
                <Icon className="h-4 w-4 flex-shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="min-w-0 flex-1 space-y-6">
          {/* --- CONNECTIONS OVERVIEW TAB --- */}
          {tab === "connections" && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <ConnectionStatusCard
                  title="PlayStation Network"
                  subtitle={
                    prefs.psnOnlineId || (prefs.hasPsnNpsso ? "Personal NPSSO" : "Not configured")
                  }
                  avatarUrl={prefs.psnAvatarUrl}
                  status={
                    prefs.psnLastError
                      ? "error"
                      : psnReady
                      ? "connected"
                      : "setup"
                  }
                  detail={
                    prefs.psnLastError
                      ? prefs.psnLastError
                      : psnReady
                      ? prefs.psnLastConnectedAt
                        ? `Verified ${new Date(prefs.psnLastConnectedAt).toLocaleDateString()}`
                        : "Ready to sync"
                      : sharedPsnAvailable
                      ? "Enter your PSN Online ID to connect"
                      : "Add your NPSSO token to sync trophies"
                  }
                  onConfigure={() => selectTab("playstation")}
                />

                <ConnectionStatusCard
                  title="Steam"
                  subtitle={prefs.steamPersonaName || prefs.steamId || "Not connected"}
                  avatarUrl={prefs.steamAvatarUrl}
                  status={
                    prefs.steamLastError
                      ? "error"
                      : steamReady
                      ? "connected"
                      : "setup"
                  }
                  detail={
                    prefs.steamLastError
                      ? prefs.steamLastError
                      : steamReady
                      ? prefs.steamLastConnectedAt
                        ? `Verified ${new Date(prefs.steamLastConnectedAt).toLocaleDateString()}`
                        : "Ready to sync"
                      : "Sign in with Steam in one click"
                  }
                  onConfigure={() => selectTab("steam")}
                />

                <ConnectionStatusCard
                  title="RetroAchievements"
                  subtitle={prefs.raUsername || "Not configured"}
                  avatarUrl={null}
                  status={raReady ? "connected" : "setup"}
                  detail={
                    raReady
                      ? "Classic console achievement tracking active"
                      : "Connect your RA username & API key"
                  }
                  onConfigure={() => selectTab("retro")}
                />
              </div>

              {/* Background Sync Actions & Recent Sync Jobs */}
              <section className="gv-surface p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-parchment">
                      Background Sync Activity
                    </h2>
                    <p className="mt-0.5 text-sm text-mute">
                      Sync runs asynchronously on the server with automatic delta detection — navigate freely while it works.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!!activeJob}
                    onClick={() => startSync({ kind: "full", pullNewGames: true, force: false })}
                    className="btn-primary text-xs"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${activeJob ? "animate-spin" : ""}`} />
                    {activeJob ? "Syncing…" : "Run full delta sync"}
                  </button>
                </div>

                {recentJobs.length === 0 ? (
                  <p className="mt-4 text-xs text-mute">
                    No sync runs recorded yet. Connect PlayStation or Steam above and click Run full delta sync.
                  </p>
                ) : (
                  <div className="mt-4 divide-y divide-ink-line/70 overflow-hidden rounded-xl border border-ink-line">
                    {recentJobs.slice(0, 6).map((j) => (
                      <div
                        key={j.id}
                        className="flex flex-wrap items-center justify-between gap-2 bg-ink-softer/30 px-3.5 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium capitalize text-parchment">
                              {j.kind} sync
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                j.status === "completed"
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : j.status === "running" || j.status === "queued"
                                  ? "bg-amber/15 text-amber"
                                  : "bg-red-500/15 text-red-400"
                              }`}
                            >
                              {j.status}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-mute">{j.phase}</p>
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] text-mute">
                          <Clock className="h-3 w-3" />
                          {new Date(j.startedAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {/* --- PLAYSTATION TAB --- */}
          {tab === "playstation" && (
            <PsnSync
              enabled={prefs.psnEnabled}
              onlineId={prefs.psnOnlineId}
              hasNpsso={prefs.hasPsnNpsso}
              sharedPsnAvailable={sharedPsnAvailable}
              avatarUrl={prefs.psnAvatarUrl}
              lastConnectedAt={prefs.psnLastConnectedAt}
              lastError={prefs.psnLastError}
              onToggle={(v) => savePrefs({ psnEnabled: v })}
              onSaveOnlineId={(v) => savePrefs({ psnOnlineId: v })}
              onSaveNpsso={(v) => savePrefs({ psnNpsso: v })}
              onClearNpsso={() => savePrefs({ clearPsnNpsso: true })}
            />
          )}

          {/* --- STEAM TAB --- */}
          {tab === "steam" && (
            <div className="space-y-6">
              <SteamImport
                initialSteamId={prefs.steamId}
                available={instance.steamImportEnabled && instance.hasSteamApiKey}
                personaName={prefs.steamPersonaName}
                avatarUrl={prefs.steamAvatarUrl}
                steamLevel={prefs.steamLevel}
                lastConnectedAt={prefs.steamLastConnectedAt}
                lastError={prefs.steamLastError}
                openidBanner={openidBanner}
                onSteamIdChanged={(next) => setPrefs((p) => (p ? { ...p, steamId: next } : p))}
              />
              <SteamAchievements
                hasSteamId={!!prefs.steamId}
                available={instance.steamImportEnabled && instance.hasSteamApiKey}
              />
            </div>
          )}

          {/* --- RETRO & EXTERNAL LINKS TAB --- */}
          {tab === "retro" && (
            <div className="space-y-6">
              <RetroAchievements
                enabled={prefs.raEnabled}
                username={prefs.raUsername}
                hasApiKey={prefs.hasRaApiKey}
                onToggle={(v) => savePrefs({ raEnabled: v })}
                onSaveUsername={(v) => savePrefs({ raUsername: v })}
                onSaveApiKey={(v) => savePrefs({ raApiKey: v })}
              />

              <section className="gv-surface p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-parchment">
                  External Profile Links
                </h2>
                <p className="mt-1 text-sm text-mute">
                  Optional quick-links to your Exophase or PSNProfiles pages, displayed on the Achievements page.
                </p>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="label">Exophase profile URL</label>
                    <input
                      className="field"
                      placeholder="https://www.exophase.com/user/..."
                      defaultValue={prefs.exophaseUrl}
                      onBlur={(e) => savePrefs({ exophaseUrl: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">PSNProfiles URL</label>
                    <input
                      className="field"
                      placeholder="https://psnprofiles.com/..."
                      defaultValue={prefs.psnProfilesUrl}
                      onBlur={(e) => savePrefs({ psnProfilesUrl: e.target.value })}
                    />
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* --- DISPLAY & THEME TAB --- */}
          {tab === "display" && (
            <div className="space-y-6">
              <section className="gv-surface p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-parchment">Appearance</h2>
                <p className="mt-1 text-sm text-mute">
                  Choose between Collector&apos;s Vault obsidian dark, warm alabaster light, or follow your OS.
                </p>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(
                    [
                      {
                        id: "dark" as const,
                        label: "Dark Obsidian",
                        desc: "Deep slate & warm gold",
                        icon: Moon,
                        swatch: "bg-[#0C0E13] border-[#2A3040]",
                        dot: "bg-[#E5A93B]",
                      },
                      {
                        id: "light" as const,
                        label: "Light Alabaster",
                        desc: "Warm parchment & amber",
                        icon: Sun,
                        swatch: "bg-[#F5F2EC] border-[#DAD4C7]",
                        dot: "bg-[#BA7A12]",
                      },
                      {
                        id: "system" as const,
                        label: "System",
                        desc: "Match device preference",
                        icon: Monitor,
                        swatch: "bg-gradient-to-br from-[#0C0E13] 50% to-[#F5F2EC] 50% border-ink-line",
                        dot: "bg-amber",
                      },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = theme === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setTheme(opt.id)}
                        className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition ${
                          active
                            ? "border-amber bg-amber/10 ring-1 ring-amber/40"
                            : "border-ink-line bg-ink-softer/40 hover:border-mute/60"
                        }`}
                      >
                        <div
                          className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-lg border ${opt.swatch}`}
                        >
                          <span className={`h-3 w-3 rounded-full ${opt.dot}`} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-sm font-semibold text-parchment">
                            <Icon className="h-3.5 w-3.5 text-amber" />
                            <span>{opt.label}</span>
                          </div>
                          <p className="text-xs text-mute">{opt.desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="gv-surface p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-parchment">Play Status &amp; Dimming</h2>
                    <p className="mt-0.5 text-sm text-mute">
                      Customize status indicators and dim finished titles in your shelf.
                    </p>
                  </div>
                  <Toggle
                    checked={prefs.statusBadgeEnabled}
                    onChange={(v) => savePrefs({ statusBadgeEnabled: v })}
                  />
                </div>

                <div className="mt-4 space-y-3 border-t border-ink-line/70 pt-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-parchment">Dim completed &amp; platinum covers</span>
                    <Toggle
                      checked={prefs.dimCompleted}
                      onChange={(v) => savePrefs({ dimCompleted: v })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm text-parchment">Dim &ldquo;Played previously&rdquo; covers</span>
                    <Toggle
                      checked={prefs.dimPlayedPreviously}
                      onChange={(v) => savePrefs({ dimPlayedPreviously: v })}
                    />
                  </div>
                  <div
                    className={
                      prefs.dimCompleted || prefs.dimPlayedPreviously ? "" : "opacity-40"
                    }
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-mute">Dim strength</span>
                      <span className="font-semibold tabular-nums text-parchment">{dimStrength}%</span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={95}
                      step={5}
                      value={dimStrength}
                      disabled={!prefs.dimCompleted && !prefs.dimPlayedPreviously}
                      onChange={(e) => setDimStrength(Number(e.target.value))}
                      onPointerUp={(e) => savePrefs({ dimStrength: Number(e.currentTarget.value) })}
                      onKeyUp={(e) => savePrefs({ dimStrength: Number(e.currentTarget.value) })}
                      className="mt-1.5 w-full accent-amber"
                    />
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {PLAY_STATUS_OPTIONS.map((opt) => (
                    <div
                      key={opt.value}
                      className="flex items-center gap-3 rounded-lg border border-ink-line/70 bg-ink-softer/40 px-3 py-2"
                    >
                      <span className="flex h-6 w-6 items-center justify-center">
                        <StatusMark
                          status={opt.value}
                          colors={statusColors}
                          idSuffix={`set-${opt.value}`}
                        />
                      </span>
                      <span className="flex-1 text-sm text-parchment">{opt.label}</span>
                      <input
                        type="color"
                        className="h-8 w-10 cursor-pointer rounded border border-ink-line bg-ink-soft"
                        value={statusColors[opt.value]}
                        onChange={(e) => updateStatusColor(opt.value, e.target.value)}
                      />
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => savePrefs({ statusColors })}
                    className="btn-primary text-xs"
                  >
                    Save status colours
                  </button>
                  <button type="button" onClick={resetStatusColors} className="btn-secondary text-xs">
                    Reset defaults
                  </button>
                </div>
              </section>

              <section className="gv-surface p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-parchment">Score Badges</h2>
                    <p className="mt-0.5 text-sm text-mute">
                      Customize colour bands for the IGDB rating badge on each cover.
                    </p>
                  </div>
                  <Toggle
                    checked={prefs.scoreBadgeEnabled}
                    onChange={(v) => savePrefs({ scoreBadgeEnabled: v })}
                  />
                </div>

                <div className="mt-4 space-y-2 overflow-x-auto">
                  <div className="grid min-w-[20rem] grid-cols-[2.25rem_1fr_1fr_auto_auto_1.5rem] items-center gap-2 text-xs text-mute">
                    <span />
                    <span>Min</span>
                    <span>Max</span>
                    <span>Circle</span>
                    <span>Text</span>
                    <span />
                  </div>
                  {bands.map((band, i) => (
                    <div
                      key={i}
                      className="grid min-w-[20rem] grid-cols-[2.25rem_1fr_1fr_auto_auto_1.5rem] items-center gap-2"
                    >
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-full font-display text-xs font-bold ring-1 ring-black/20"
                        style={{ backgroundColor: band.bg, color: band.fg }}
                      >
                        {band.max}
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className="field py-1.5 text-xs"
                        value={band.min}
                        onChange={(e) => updateBand(i, { min: clampScore(parseInt(e.target.value, 10)) })}
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className="field py-1.5 text-xs"
                        value={band.max}
                        onChange={(e) => updateBand(i, { max: clampScore(parseInt(e.target.value, 10)) })}
                      />
                      <input
                        type="color"
                        className="h-8 w-10 cursor-pointer rounded border border-ink-line bg-ink-soft"
                        value={band.bg}
                        onChange={(e) => updateBand(i, { bg: e.target.value })}
                      />
                      <input
                        type="color"
                        className="h-8 w-10 cursor-pointer rounded border border-ink-line bg-ink-soft"
                        value={band.fg}
                        onChange={(e) => updateBand(i, { fg: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => removeBand(i)}
                        className="text-mute transition hover:text-red-400"
                        aria-label="Remove band"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={addBand} className="btn-secondary text-xs">
                    + Add band
                  </button>
                  <button
                    type="button"
                    onClick={() => savePrefs({ scoreBadgeBands: bands })}
                    className="btn-primary text-xs"
                  >
                    Save badge colours
                  </button>
                  <button type="button" onClick={resetBands} className="btn-secondary text-xs">
                    Reset defaults
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* --- ACCOUNT & BACKUP TAB --- */}
          {tab === "account" && (
            <div className="space-y-6">
              <section className="gv-surface p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-parchment">Account Security</h2>
                    <p className="mt-0.5 text-sm text-mute">Update your username or password.</p>
                  </div>
                  <button onClick={handleLogout} className="btn-secondary text-xs text-red-400">
                    <LogOut className="h-3.5 w-3.5" />
                    Log out
                  </button>
                </div>

                <form onSubmit={handleAccountSubmit} className="mt-5 space-y-4">
                  <div>
                    <label className="label">Current password</label>
                    <input
                      type="password"
                      required
                      className="field"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="label">New username (optional)</label>
                      <input
                        className="field"
                        value={newUsername}
                        onChange={(e) => setNewUsername(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="label">New password (optional)</label>
                      <input
                        type="password"
                        className="field"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                      />
                    </div>
                  </div>
                  {accountMsg && <p className="text-xs text-amber">{accountMsg}</p>}
                  <button type="submit" disabled={accountSaving} className="btn-primary text-xs">
                    {accountSaving ? "Saving…" : "Update account"}
                  </button>
                </form>
              </section>

              <section className="gv-surface p-5 sm:p-6">
                <h2 className="font-display text-lg font-bold text-parchment">Personal Backup &amp; Restore</h2>
                <p className="mt-1 text-sm text-mute">
                  Export every game in your account and your preferences as JSON, or restore from a previous backup.
                </p>

                <div className="mt-4">
                  <a href="/api/backup" download className="btn-secondary text-xs">
                    <Download className="h-3.5 w-3.5" />
                    Download my backup (.json)
                  </a>
                </div>

                <div className="mt-5 space-y-3 border-t border-ink-line/70 pt-4">
                  <label className="label">Restore from JSON file</label>
                  <input
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-xs text-mute file:mr-3 file:rounded-md file:border file:border-ink-line file:bg-ink-softer file:px-3 file:py-1.5 file:text-parchment"
                  />
                  <div className="flex flex-wrap gap-4 text-xs text-parchment">
                    <label className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="importmode"
                        checked={importMode === "merge"}
                        onChange={() => setImportMode("merge")}
                        className="accent-amber"
                      />
                      Merge (keep existing games)
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        name="importmode"
                        checked={importMode === "replace"}
                        onChange={() => setImportMode("replace")}
                        className="accent-amber"
                      />
                      Replace (wipe current games first)
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={runImport}
                    disabled={!importFile || backupBusy}
                    className="btn-primary text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {backupBusy ? "Importing…" : "Import backup"}
                  </button>
                  {backupMsg && <p className="text-xs text-amber">{backupMsg}</p>}
                </div>
              </section>
            </div>
          )}

          {/* --- SITE ADMINISTRATION TAB (ADMIN ONLY) --- */}
          {tab === "admin" && instance.isAdmin && (
            <div className="space-y-6">
              {/* Row 1: Shared PlayStation Service Token + Users & Invites */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <section className="gv-surface p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-lg font-bold text-parchment">
                          Shared PlayStation Service Token
                        </h2>
                        <span className="rounded-full border border-teal/40 bg-teal/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-teal">
                          Exophase-style
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-mute">
                        Configure one instance-wide PlayStation NPSSO token so any user on this GameVault can
                        sync simply by entering their public PSN Online ID — no personal NPSSO token required.
                      </p>
                    </div>
                    <Toggle
                      checked={instance.sharedPsnEnabled}
                      onChange={(v) => saveInstance({ sharedPsnEnabled: v })}
                    />
                  </div>

                  {instance.sharedPsnLastError && (
                    <p className="mt-3 text-xs text-amber">{instance.sharedPsnLastError}</p>
                  )}

                  <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <label className="label">
                        Shared NPSSO token{" "}
                        {instance.hasSharedPsnNpsso && (
                          <span className="text-emerald-400">(active &amp; auto-refreshing)</span>
                        )}
                      </label>
                      <input
                        type="password"
                        className="field"
                        placeholder={instance.hasSharedPsnNpsso ? "••••••••••••••••" : "Paste 64-char NPSSO token"}
                        value={sharedPsnNpssoInput}
                        onChange={(e) => setSharedPsnNpssoInput(e.target.value)}
                        onBlur={() =>
                          sharedPsnNpssoInput.trim() &&
                          saveInstance({ sharedPsnNpsso: sharedPsnNpssoInput.trim() })
                        }
                      />
                    </div>
                    {instance.hasSharedPsnNpsso && (
                      <button
                        type="button"
                        onClick={() => saveInstance({ clearSharedPsnNpsso: true })}
                        className="btn-secondary text-xs text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear token
                      </button>
                    )}
                  </div>
                </section>

                <section className="gv-surface p-5 sm:p-6">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-amber" />
                    <h2 className="font-display text-lg font-bold text-parchment">Users &amp; Invites</h2>
                  </div>
                  <p className="mt-1 text-sm text-mute">
                    Each user has an isolated collection and personal credentials.
                  </p>

                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    <input
                      className="field flex-1"
                      placeholder="New username"
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                    />
                    <button type="button" onClick={inviteUser} className="btn-primary text-xs">
                      <Copy className="h-3.5 w-3.5" />
                      Create &amp; copy invite
                    </button>
                  </div>
                  {usersMsg && <p className="mt-2 text-xs text-amber">{usersMsg}</p>}

                  <div className="mt-4 divide-y divide-ink-line/70 overflow-hidden rounded-xl border border-ink-line">
                    {users.map((u) => (
                      <div
                        key={u.id}
                        className="flex flex-wrap items-center justify-between gap-2 bg-ink-softer/30 px-3.5 py-2.5 text-sm"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-parchment">{u.username}</span>
                          {u.role === "admin" && (
                            <span className="rounded-full bg-amber/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber">
                              admin
                            </span>
                          )}
                          {u.pending && (
                            <span className="text-xs text-mute">
                              {u.inviteExpired ? "invite expired" : "invite pending"}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {u.pending && (
                            <button
                              type="button"
                              onClick={() => regenInvite(u.id)}
                              className="btn-secondary h-7 px-2.5 text-xs"
                            >
                              {u.inviteExpired ? "New link" : "Copy link"}
                            </button>
                          )}
                          {u.role !== "admin" && (
                            <button
                              type="button"
                              onClick={() => deleteUser(u)}
                              className="btn-secondary h-7 px-2.5 text-xs text-red-400"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              </div>

              {/* Row 2: Core API Integrations in balanced 2-column cards */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <section className="gv-surface p-5 sm:p-6">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-bold text-parchment">IGDB Metadata</h2>
                      <p className="mt-0.5 text-xs text-mute">
                        Cover art, release dates, summaries, Discover, and Release Calendar via Twitch developer credentials.
                      </p>
                    </div>
                    <Toggle
                      checked={instance.igdbEnabled}
                      onChange={(v) => saveInstance({ igdbEnabled: v })}
                    />
                  </div>
                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label">
                        Twitch Client ID{" "}
                        {instance.hasTwitchClientIdFromEnv && (
                          <span className="text-emerald-400">(set via .env)</span>
                        )}
                      </label>
                      <input
                        className="field"
                        placeholder={
                          instance.hasTwitchClientIdFromEnv
                            ? "Using TWITCH_CLIENT_ID from .env"
                            : ""
                        }
                        value={twitchClientIdInput}
                        onChange={(e) => setTwitchClientIdInput(e.target.value)}
                        onBlur={() => {
                          if (twitchClientIdInput.trim() !== (instance.twitchClientId ?? "").trim()) {
                            saveInstance({ twitchClientId: twitchClientIdInput.trim() });
                          }
                        }}
                      />
                    </div>
                    <div>
                      <label className="label">
                        Twitch Client Secret{" "}
                        {instance.hasTwitchClientSecret && (
                          <span className="text-emerald-400">
                            ({instance.twitchClientSecretFromEnv ? "set via .env" : "set"})
                          </span>
                        )}
                      </label>
                      <input
                        type="password"
                        className="field"
                        placeholder={instance.hasTwitchClientSecret ? "••••••••" : ""}
                        value={twitchSecretInput}
                        onChange={(e) => setTwitchSecretInput(e.target.value)}
                        onBlur={() =>
                          twitchSecretInput.trim() &&
                          saveInstance({ twitchClientSecret: twitchSecretInput.trim() })
                        }
                      />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={testIgdb}
                      disabled={igdbTesting}
                      className="btn-secondary h-8 px-3 text-xs"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${igdbTesting ? "animate-spin" : ""}`} />
                      {igdbTesting ? "Testing IGDB…" : "Test connection"}
                    </button>
                    {igdbTestResult && (
                      <div
                        className={`flex flex-1 items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                          igdbTestResult.ok
                            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                            : "border-red-500/30 bg-red-500/10 text-red-300"
                        }`}
                      >
                        {igdbTestResult.ok ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <div className="min-w-0 break-words">
                          {igdbTestResult.ok ? (
                            <>
                              IGDB connected
                              {igdbTestResult.sampleGame
                                ? ` (verified with "${igdbTestResult.sampleGame}")`
                                : ""}
                              {igdbTestResult.clientIdPreview && (
                                <span className="text-mute">
                                  {" "}
                                  · Client ID {igdbTestResult.clientIdPreview} (
                                  {igdbTestResult.clientIdSource})
                                </span>
                              )}
                              {!igdbTestResult.igdbEnabled && (
                                <span className="ml-1 text-amber">
                                  · Note: IGDB toggle above is currently off.
                                </span>
                              )}
                            </>
                          ) : (
                            <>
                              {igdbTestResult.error}
                              {igdbTestResult.clientIdSource && (
                                <span className="mt-0.5 block text-[11px] opacity-80">
                                  Sources: Client ID ({igdbTestResult.clientIdSource}
                                  {igdbTestResult.clientIdPreview
                                    ? `, ${igdbTestResult.clientIdPreview}`
                                    : ""}
                                  ) · Client Secret ({igdbTestResult.clientSecretSource})
                                </span>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                <section className="gv-surface divide-y divide-ink-line/70 p-5 sm:p-6">
                  <div className="pb-5">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-base font-bold text-parchment">Steam Web API</h2>
                        <p className="mt-0.5 text-xs text-mute">
                          One free key covers all users — get one at{" "}
                          <a
                            className="inline-flex items-center gap-0.5 text-amber hover:underline"
                            href="https://steamcommunity.com/dev/apikey"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            steamcommunity.com/dev/apikey <ExternalLink className="h-3 w-3" />
                          </a>
                          .
                        </p>
                      </div>
                      <Toggle
                        checked={instance.steamImportEnabled}
                        onChange={(v) => saveInstance({ steamImportEnabled: v })}
                      />
                    </div>
                    <div className="mt-3">
                      <label className="label">
                        Steam Web API Key {instance.hasSteamApiKey && <span className="text-emerald-400">(set)</span>}
                      </label>
                      <input
                        type="password"
                        className="field"
                        placeholder={instance.hasSteamApiKey ? "••••••••" : ""}
                        value={steamKeyInput}
                        onChange={(e) => setSteamKeyInput(e.target.value)}
                        onBlur={() => steamKeyInput && saveInstance({ steamApiKey: steamKeyInput })}
                      />
                    </div>
                  </div>

                  <div className="pt-5">
                    <h2 className="font-display text-base font-bold text-parchment">SteamGridDB Cover Art</h2>
                    <p className="mt-0.5 text-xs text-mute">
                      Community portrait cover art fallback from{" "}
                      <a
                        className="inline-flex items-center gap-0.5 text-amber hover:underline"
                        href="https://www.steamgriddb.com/profile/preferences/api"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        steamgriddb.com <ExternalLink className="h-3 w-3" />
                      </a>
                      .
                    </p>
                    <div className="mt-3">
                      <label className="label">
                        API Key {instance.hasSteamGridDbApiKey && <span className="text-emerald-400">(set)</span>}
                      </label>
                      <input
                        type="password"
                        className="field"
                        placeholder={instance.hasSteamGridDbApiKey ? "••••••••" : ""}
                        value={steamGridDbKeyInput}
                        onChange={(e) => setSteamGridDbKeyInput(e.target.value)}
                        onBlur={() =>
                          steamGridDbKeyInput && saveInstance({ steamGridDbApiKey: steamGridDbKeyInput })
                        }
                      />
                    </div>
                  </div>
                </section>
              </div>

              {/* Row 3: Feeds & Pricing */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <section className="gv-surface p-5 sm:p-6">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-base font-bold text-parchment">Currently Free Feed</span>
                    <Toggle
                      checked={instance.freeGamesEnabled}
                      onChange={(v) => saveInstance({ freeGamesEnabled: v })}
                    />
                  </div>
                  <div className="mt-3">
                    <label className="label">Refresh interval (hours)</label>
                    <input
                      type="number"
                      min={1}
                      max={168}
                      className="field text-xs"
                      defaultValue={instance.freeGamesTtlHours}
                      onBlur={(e) => {
                        const n = Math.min(168, Math.max(1, Math.round(Number(e.target.value))));
                        if (Number.isFinite(n)) saveInstance({ freeGamesTtlHours: n });
                      }}
                    />
                  </div>
                </section>

                <section className="gv-surface space-y-3 p-5 sm:p-6">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-base font-bold text-parchment">HowLongToBeat</span>
                    <Toggle
                      checked={instance.hltbEnabled}
                      onChange={(v) => saveInstance({ hltbEnabled: v })}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-ink-line/60 pt-3">
                    <span className="font-display text-base font-bold text-parchment">PriceCharting</span>
                    <Toggle
                      checked={instance.priceChartingEnabled}
                      onChange={(v) => saveInstance({ priceChartingEnabled: v })}
                    />
                  </div>
                  <input
                    className="field text-xs"
                    defaultValue={instance.currencyApiUrl}
                    placeholder="https://open.er-api.com/v6/latest/USD"
                    onBlur={(e) => saveInstance({ currencyApiUrl: e.target.value })}
                  />
                </section>
              </div>

              {/* Full Instance Backup + Updates */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
                <section className="gv-surface p-5 sm:p-6">
                  <h2 className="font-display text-lg font-bold text-parchment">Full Instance Backup</h2>
                  <p className="mt-1 text-xs text-mute">
                    Disaster recovery export containing every account, game library, and integration setting.
                  </p>
                  <div className="mt-4">
                    <a href="/api/admin/backup" download className="btn-secondary text-xs">
                      <Download className="h-3.5 w-3.5" />
                      Download instance backup
                    </a>
                  </div>
                  <div className="mt-4 space-y-2 border-t border-ink-line/70 pt-4">
                    <label className="label">Restore entire instance</label>
                    <input
                      type="file"
                      accept="application/json,.json"
                      onChange={(e) => setInstImportFile(e.target.files?.[0] ?? null)}
                      className="block w-full text-xs text-mute file:mr-3 file:rounded-md file:border file:border-ink-line file:bg-ink-softer file:px-3 file:py-1.5 file:text-parchment"
                    />
                    <button
                      type="button"
                      onClick={runInstanceRestore}
                      disabled={!instImportFile || backupBusy}
                      className="btn-secondary text-xs text-red-400"
                    >
                      {backupBusy ? "Restoring…" : "Wipe & restore instance"}
                    </button>
                  </div>
                </section>

                <UpdatesPanel />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="text-sm text-mute">Loading settings…</p>}>
      <SettingsContent />
    </Suspense>
  );
}

function ConnectionStatusCard({
  title,
  subtitle,
  avatarUrl,
  status,
  detail,
  onConfigure,
}: {
  title: string;
  subtitle: string;
  avatarUrl: string | null;
  status: "connected" | "setup" | "error";
  detail: string;
  onConfigure: () => void;
}) {
  return (
    <div className="gv-surface flex flex-col justify-between p-4">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt=""
                className="h-9 w-9 flex-shrink-0 rounded-full border border-ink-line object-cover"
              />
            ) : (
              <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-ink-softer text-xs font-bold text-mute">
                {title.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="truncate font-display text-sm font-bold text-parchment">{title}</h3>
              <p className="truncate text-xs text-mute">{subtitle}</p>
            </div>
          </div>

          {status === "connected" ? (
            <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
              <CheckCircle2 className="h-3 w-3" />
              Ready
            </span>
          ) : status === "error" ? (
            <span className="inline-flex flex-shrink-0 items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10px] font-semibold text-red-400">
              <AlertTriangle className="h-3 w-3" />
              Issue
            </span>
          ) : (
            <span className="flex-shrink-0 rounded-full bg-ink-softer px-2 py-0.5 text-[10px] font-medium text-mute">
              Setup
            </span>
          )}
        </div>
        <p className="mt-3 line-clamp-2 text-xs text-mute">{detail}</p>
      </div>

      <button
        type="button"
        onClick={onConfigure}
        className="btn-secondary mt-4 w-full py-1.5 text-xs"
      >
        {status === "connected" ? "Manage & sync" : "Configure"}
      </button>
    </div>
  );
}

function clampScore(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`h-6 w-11 flex-shrink-0 rounded-full transition ${
        checked ? "bg-amber" : "bg-ink-line"
      }`}
    >
      <span
        className={`block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow transition ${
          checked ? "translate-x-[22px]" : ""
        }`}
      />
    </button>
  );
}
