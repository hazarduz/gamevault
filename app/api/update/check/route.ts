import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tenant";
import { getSettings } from "@/lib/settings";
import { checkForUpdate } from "@/lib/updater";

export const dynamic = "force-dynamic";

// GET /api/update/check — admin-only, same as every other instance setting.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!isAdmin(user)) {
    return NextResponse.json({ error: "Only the admin can check for updates." }, { status: 403 });
  }

  const settings = await getSettings();
  try {
    const result = await checkForUpdate(settings.updateRepo, settings.updateGithubToken);
    return NextResponse.json(result);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 502 });
  }
}
