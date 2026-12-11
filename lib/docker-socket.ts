// Minimal Docker Engine API client over the unix socket. Used by the main
// app only to inspect its own container, spawn the one-shot update helper,
// and read that helper's logs back — never to touch a running container
// directly (see scripts/self-update.js for the actual recreate, which runs
// detached inside the helper so it can safely stop/replace this one).
import http from "node:http";
import fs from "node:fs";

export const SOCKET = process.env.DOCKER_SOCKET || "/var/run/docker.sock";

export function hasDocker(): boolean {
  try {
    return fs.statSync(SOCKET).isSocket();
  } catch {
    return false;
  }
}

export function dockerRequest(method: string, path: string, body?: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath: SOCKET, path, method, headers: { "Content-Type": "application/json" } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString("utf8");
          if ((res.statusCode ?? 0) >= 400) {
            let msg = text.trim();
            try {
              msg = JSON.parse(text).message || msg;
            } catch {
              /* not JSON */
            }
            const err: any = new Error(`Docker: ${msg} (${method} ${path.split("?")[0]} → ${res.statusCode})`);
            err.status = res.statusCode;
            return reject(err);
          }
          if (/logs/.test(path)) return resolve(buf);
          try {
            resolve(text ? JSON.parse(text) : null);
          } catch {
            resolve(text);
          }
        });
      }
    );
    req.on("error", (e: any) =>
      reject(
        e.code === "EACCES"
          ? new Error(`GameVault isn't allowed to use ${SOCKET}. Check the socket is mounted.`)
          : e
      )
    );
    req.setTimeout(60_000, () => req.destroy(new Error("Docker took too long to answer.")));
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

// Turns a non-TTY container log stream (8-byte frame headers) into plain text.
export function demuxLogs(buf: Buffer | string): string {
  if (!Buffer.isBuffer(buf)) return String(buf || "");
  let out = "";
  let i = 0;
  while (i + 8 <= buf.length && (buf[i] === 1 || buf[i] === 2) && buf[i + 1] === 0) {
    const len = buf.readUInt32BE(i + 4);
    out += buf.subarray(i + 8, i + 8 + len).toString("utf8");
    i += 8 + len;
  }
  return i === 0 ? buf.toString("utf8") : out;
}
