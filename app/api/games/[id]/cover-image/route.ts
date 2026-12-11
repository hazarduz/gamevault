import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";
import {
  MAX_UPLOAD_BYTES,
  storeCoverImageBuffer,
  fetchAndStoreCoverFromUrl,
} from "@/lib/cover-storage";

export const dynamic = "force-dynamic";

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

// POST /api/games/[id]/cover-image — either multipart/form-data (field
// "file", a manual upload) or application/json ({ imageUrl }, picked from
// a SteamGridDB search — see lib/cover-storage.ts for the host allowlist).
// Either way resizes/re-encodes server-side (sharp is already a dependency
// for next/image) so the stored blob stays small.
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

    try {
      await fetchAndStoreCoverFromUrl(params.id, imageUrl);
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
    await storeCoverImageBuffer(params.id, Buffer.from(await file.arrayBuffer()));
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
