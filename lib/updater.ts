// One-click updates via the Docker socket, modelled on the same approach
// used in BreezeMail. The running app can't safely replace its own
// container (stopping it would kill this process mid-update), so
// "Update Now" spawns a one-shot helper container — from the same image
// GameVault is running right now — which does the actual stop/recreate/
// start dance against the real container (see scripts/self-update.js) and
// exits. This module only ever inspects containers or creates the helper;
// it never stops or removes the real one itself.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { getSettings } from "@/lib/settings";
import { dockerRequest, demuxLogs, hasDocker, SOCKET } from "@/lib/docker-socket";

export const CURRENT_VERSION: string = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"));
    return pkg.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
})();

export function parseVersion(s: string): [number, number, number] | null {
  const m = String(s).match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
}
export function cmpVersion(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
const fmt = (v: [number, number, number]) => v.join(".");

export type UpdateMode = "docker" | "manual";
export function updateMode(): UpdateMode {
  return hasDocker() ? "docker" : "manual";
}

export interface ReleaseChange {
  version: string;
  tag: string;
  name: string;
  notes: string;
  publishedAt: string | null;
  url: string;
}
export interface CheckResult {
  current: string;
  latest: ReleaseChange | null;
  changes: ReleaseChange[];
  mode: UpdateMode;
}

// Returns { current, latest, changes[] } where changes = every release
// newer than the running one, newest first.
export async function checkForUpdate(repo: string, token?: string | null): Promise<CheckResult> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "GameVault-Updater",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const releases: (ReleaseChange & { v: [number, number, number] })[] = [];
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`, {
      headers,
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    if (res.status === 404) {
      throw new Error(`Release repo "${repo}" not found. If it's private, add a GitHub token below.`);
    }
    if ((res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0") {
      const resetHeader = res.headers.get("x-ratelimit-reset");
      const reset = new Date(Number(resetHeader) * 1000);
      const when = Number.isNaN(reset.getTime())
        ? "within the hour"
        : `after ${reset.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
      throw new Error(
        `GitHub's limit on update checks from your network was reached. Try again ${when}, or add a GitHub token below.`
      );
    }
    if (!res.ok) throw new Error(`GitHub returned ${res.status}.`);
    const list: any[] = await res.json();
    for (const r of list) {
      if (r.draft || r.prerelease) continue;
      const v = parseVersion(r.tag_name);
      if (v) {
        releases.push({
          version: fmt(v),
          v,
          tag: r.tag_name,
          name: r.name || r.tag_name,
          notes: (r.body || "").trim(),
          publishedAt: r.published_at,
          url: r.html_url,
        });
      }
    }
    if (list.length < 100) break;
  }

  const cur = parseVersion(CURRENT_VERSION) || [0, 0, 0];
  releases.sort((a, b) => cmpVersion(b.v, a.v));
  const newer = releases.filter((r) => cmpVersion(r.v, cur) > 0).map(({ v, ...r }) => r);
  return { current: fmt(cur), latest: newer[0] || null, changes: newer, mode: updateMode() };
}

const HELPER_LABEL = "gamevault.update-helper";

// GameVault's own container (its hostname is the container ID unless a
// custom hostname was set).
async function ownContainer(): Promise<any> {
  const candidates = [os.hostname(), process.env.GAMEVAULT_CONTAINER, "gamevault"].filter(
    (v): v is string => !!v
  );
  for (const id of candidates) {
    try {
      return await dockerRequest("GET", `/containers/${encodeURIComponent(id)}/json`);
    } catch {
      // try the next name
    }
  }
  throw new Error(
    "GameVault couldn't find its own container in Docker. If you gave it a custom hostname, set GAMEVAULT_CONTAINER to the container's name."
  );
}

async function saveLastUpdateResult(result: Record<string, unknown>) {
  await getSettings(); // ensure the row exists first
  await prisma.settings.update({
    where: { id: "singleton" },
    data: { lastUpdateResult: JSON.stringify(result) },
  });
}

export async function getLastUpdateResult(): Promise<any | null> {
  const settings = await getSettings();
  if (!settings.lastUpdateResult) return null;
  try {
    return JSON.parse(settings.lastUpdateResult);
  } catch {
    return null;
  }
}

// Reads the result of any finished update helper, removes it, and
// reports whether one is still running. Called on every /api/update/status
// request rather than on a background timer — the Settings page polls
// status anyway while watching an update, and that poll is what notices
// the helper finished (possibly after this very container was replaced).
export async function collectUpdateHelpers(): Promise<{ running: boolean }> {
  if (updateMode() !== "docker") return { running: false };

  let running = false;
  const list: any[] = await dockerRequest(
    "GET",
    `/containers/json?all=true&filters=${encodeURIComponent(JSON.stringify({ label: [HELPER_LABEL] }))}`
  ).catch(() => []);

  for (const c of list || []) {
    const justCreated = c.State === "created" && Date.now() / 1000 - c.Created < 60;
    if (c.State === "running" || justCreated) {
      running = true;
      continue;
    }
    const logs = demuxLogs(
      await dockerRequest("GET", `/containers/${c.Id}/logs?stdout=true&stderr=true&tail=200`).catch(() => "")
    );
    const line = logs
      .split("\n")
      .reverse()
      .find((l) => l.startsWith("RESULT "));
    let result: any = { ok: false, message: "The update helper stopped without saying why." };
    try {
      if (line) result = JSON.parse(line.slice(7));
    } catch {
      /* keep default */
    }
    const steps = logs
      .split("\n")
      .filter((l) => l.startsWith("[update] "))
      .map((l) => l.slice(9));
    await saveLastUpdateResult({ ...result, steps, version: CURRENT_VERSION, finishedAt: new Date().toISOString() });
    await dockerRequest("DELETE", `/containers/${c.Id}?force=true`).catch(() => {});
  }
  return { running };
}

export async function applyUpdate(targetVersion: string): Promise<{ message: string }> {
  if (updateMode() !== "docker") {
    throw new Error(
      "One-click updates need the Docker socket mounted — see the README, or update by running `docker compose pull && docker compose up -d`."
    );
  }
  const { running } = await collectUpdateHelpers();
  if (running) throw new Error("An update is already in progress.");

  const self = await ownContainer();
  const socketOnHost: string = self.Mounts?.find((m: any) => m.Destination === SOCKET)?.Source || SOCKET;

  const env = [`TARGET_CONTAINER=${self.Id}`, `DOCKER_SOCKET=${SOCKET}`];
  for (const k of ["REGISTRY_USERNAME", "REGISTRY_TOKEN"]) {
    if (process.env[k]) env.push(`${k}=${process.env[k]}`);
  }

  const helperBody = (image: string) => ({
    Image: image,
    Cmd: ["node", "scripts/self-update.js"],
    Env: env,
    Labels: { [HELPER_LABEL]: "true" },
    Healthcheck: { Test: ["NONE"] },
    HostConfig: {
      Binds: [`${socketOnHost}:${SOCKET}`],
      NetworkMode: "none",
      RestartPolicy: { Name: "no" },
    },
  });

  const name = `gamevault-update-${Date.now()}`;
  let helper: any;
  try {
    // The image GameVault is running now (by ID); the helper then downloads the new one.
    helper = await dockerRequest("POST", `/containers/create?name=${name}`, helperBody(self.Image));
  } catch (e: any) {
    if (e.status !== 404) throw e;
    // That exact image is no longer addressable by ID (e.g. its tag moved): use the image name instead.
    helper = await dockerRequest("POST", `/containers/create?name=${name}`, helperBody(self.Config.Image));
  }

  await saveLastUpdateResult({ ok: null, message: "Updating…", target: targetVersion, startedAt: new Date().toISOString() });
  await dockerRequest("POST", `/containers/${helper.Id}/start`);
  return { message: `Downloading v${targetVersion}. GameVault will restart in a moment.` };
}
