// Shared by the per-game cover-image route (manual upload, or a single
// SteamGridDB pick) and the home page's bulk "Search SteamGridDB for art"
// action, so both store a custom cover exactly the same way.
import { prisma } from "@/lib/prisma";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15MB raw upload, before resizing
// 3:4 cover aspect throughout the UI (see the aspect-[3/4] card/banner
// classes) — bound to roughly double the display size, not the original
// photo/scan resolution, so the DB isn't storing multi-megabyte blobs.
const MAX_WIDTH = 900;
const MAX_HEIGHT = 1200;

export async function storeCoverImageBuffer(gameId: string, input: Buffer): Promise<void> {
  const sharp = (await import("sharp")).default;
  const resized = await sharp(input)
    .resize({ width: MAX_WIDTH, height: MAX_HEIGHT, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer();

  await prisma.game.update({
    where: { id: gameId },
    data: {
      coverImageData: resized,
      coverImageType: "image/webp",
      customCoverSet: true,
      coverImageUpdatedAt: new Date(),
    },
  });
}

// Hosts a server-side image fetch may pull from — deliberately not "any
// URL", to keep this from being an open SSRF proxy. Only ever populated by
// this app's own SteamGridDB search (lib/steamgriddb.ts), never a
// free-text field in the UI.
const ALLOWED_IMAGE_HOSTS = [/(^|\.)steamgriddb\.com$/i];

export function isAllowedCoverImageUrl(url: URL): boolean {
  return url.protocol === "https:" && ALLOWED_IMAGE_HOSTS.some((re) => re.test(url.hostname));
}

export async function fetchAndStoreCoverFromUrl(gameId: string, imageUrl: string): Promise<void> {
  const parsed = new URL(imageUrl);
  if (!isAllowedCoverImageUrl(parsed)) throw new Error("That image host isn't allowed.");

  const res = await fetch(parsed.toString(), { cache: "no-store" });
  if (!res.ok) throw new Error(`Fetching that image returned ${res.status}.`);
  const contentLength = Number(res.headers.get("content-length") ?? 0);
  if (contentLength > MAX_UPLOAD_BYTES) throw new Error("That image is too large.");
  const input = Buffer.from(await res.arrayBuffer());
  if (input.byteLength > MAX_UPLOAD_BYTES) throw new Error("That image is too large.");

  await storeCoverImageBuffer(gameId, input);
}
