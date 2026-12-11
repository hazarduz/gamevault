import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/session";
import { isAdmin } from "@/lib/tenant";
import { CURRENT_VERSION, updateMode, collectUpdateHelpers, getLastUpdateResult } from "@/lib/updater";

export const dynamic = "force-dynamic";

// GET /api/update/status — admin-only. Also does the "tidy up a finished
// update helper" work (see lib/updater.ts's collectUpdateHelpers) rather
// than a background timer: the Settings page polls this while watching an
// update, and that poll is what notices the helper finished — possibly
// after this very container was replaced by it.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!isAdmin(user)) {
    return NextResponse.json({ error: "Only the admin can check update status." }, { status: 403 });
  }

  const { running } = await collectUpdateHelpers();
  const last = await getLastUpdateResult();
  return NextResponse.json({ mode: updateMode(), version: CURRENT_VERSION, running, last });
}
