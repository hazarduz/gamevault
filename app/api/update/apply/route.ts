import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tenant";
import { applyUpdate } from "@/lib/updater";

export const dynamic = "force-dynamic";

// POST /api/update/apply { version: string } — admin-only.
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!isAdmin(user)) {
    return NextResponse.json({ error: "Only the admin can apply updates." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const version = typeof body?.version === "string" ? body.version : "";
  if (!version) return NextResponse.json({ error: "version is required" }, { status: 400 });

  try {
    const result = await applyUpdate(version);
    return NextResponse.json(result);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 502 });
  }
}
