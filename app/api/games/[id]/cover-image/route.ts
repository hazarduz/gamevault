import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15MB raw upload, before resizing
// 3:4 cover aspect throughout the UI (see the aspect-[3/4] card/banner
// classes) — bound to roughly double the display size, not the original
// photo/scan resolution, so the DB isn't storing multi-megabyte blobs.
const MAX_WIDTH = 900;
const MAX_HEIGHT = 1200;

// GET /api/games/[id]/cover-image — deliberately NOT auth-gated. Game ids
// are unguessable cuids (same trust level as an IGDB cover URL), and
// leaving this open lets next/image's own optimizer fetch it same-origin
// without needing to forward the viewer's session cookie.
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const game = await prisma.game.findUnique({
    where: { id: params.id },
    select: { coverImageData: true, coverImageType: true },
  });
  if (!game || !game.coverImageData) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return new NextResponse(game.coverImageData as any, {
    headers: {
      "Content-Type": game.coverImageType || "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}

// Hosts a `{ imageUrl }` JSON POST may fetch from — deliberately not
// "any URL", to keep this endpoint from being an open SSRF proxy. Only
// ever populated by this app's own SteamGridDB picker (lib/steamgriddb.ts),
// never a free-text field in the UI.
const ALLOWED_IMAGE_HOSTS = [/(^|\.)steamgriddb\.com$/i];

async function storeCoverImage(gameId: string, input: Buffer) {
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

// POST /api/games/[id]/cover-image — either multipart/form-data (field
// "file", a manual upload) or application/json ({ imageUrl }, picked from
// a SteamGridDB search). Either way resizes/re-encodes server-side (sharp
// is already a dependency for next/image) so the stored blob stays small.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const game = await prisma.game.findUnique({ where: { id: params.id }, select: { userId: true } });
  if (!game || game.userId !== user.id) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const contentType = req.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const body = await req.json().catch(() => null);
    const imageUrl = typeof body?.imageUrl === "string" ? body.imageUrl : null;
    if (!imageUrl) return NextResponse.json({ error: "imageUrl is required" }, { status: 400 });

    let parsed: URL;
    try {
      parsed = new URL(imageUrl);
    } catch {
      return NextResponse.json({ error: "Not a valid URL." }, { status: 400 });
    }
    if (parsed.protocol !== "https:" || !ALLOWED_IMAGE_HOSTS.some((re) => re.test(parsed.hostname))) {
      return NextResponse.json({ error: "That image host isn't allowed." }, { status: 400 });
    }

    try {
      const imgRes = await fetch(parsed.toString(), { cache: "no-store" });
      if (!imgRes.ok) throw new Error(`Fetching that image returned ${imgRes.status}.`);
      const contentLength = Number(imgRes.headers.get("content-length") ?? 0);
      if (contentLength > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: "That image is too large." }, { status: 400 });
      }
      const input = Buffer.from(await imgRes.arrayBuffer());
      if (input.byteLength > MAX_UPLOAD_BYTES) {
        return NextResponse.json({ error: "That image is too large." }, { status: 400 });
      }
      await storeCoverImage(params.id, input);
      return NextResponse.json({ ok: true, updatedAt: new Date().toISOString() });
    } catch (e: any) {
      return NextResponse.json(
        { error: e?.message || "Couldn't fetch or read that image." },
        { status: 400 }
      );
    }
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data or a JSON { imageUrl }." },
      { status: 400 }
    );
  }
  const file = form.get("file");
  if (!(file instanceof Blob)) {
    return NextResponse.json({ error: "No file provided." }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "That file is empty." }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { error: `That file is too large — max ${MAX_UPLOAD_BYTES / 1024 / 1024}MB.` },
      { status: 400 }
    );
  }

  try {
    await storeCoverImage(params.id, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ ok: true, updatedAt: new Date().toISOString() });
  } catch (e: any) {
    return NextResponse.json(
      { error: "Couldn't read that as an image — try a different file." },
      { status: 400 }
    );
  }
}

// DELETE /api/games/[id]/cover-image — revert to the official (IGDB/Steam/
// PSN) art already sitting in `coverUrl`.
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const game = await prisma.game.findUnique({ where: { id: params.id }, select: { userId: true } });
  if (!game || game.userId !== user.id) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await prisma.game.update({
    where: { id: params.id },
    data: {
      coverImageData: null,
      coverImageType: null,
      customCoverSet: false,
      coverImageUpdatedAt: null,
    },
  });

  return NextResponse.json({ ok: true });
}
