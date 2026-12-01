import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/session-token";

// Anything not in this list requires a valid session cookie.
const PUBLIC_PATHS = ["/login"];
// /api/cron/ isn't actually public — it's gated by its own X-Cron-Secret
// check inside the route (see app/api/cron/sync-all/route.ts) since the
// scheduled job that calls it has no user session to send.
const PUBLIC_API_PREFIXES = ["/api/auth/", "/api/cron/"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const isPublicPage =
    PUBLIC_PATHS.includes(pathname) || pathname.startsWith("/invite/");
  const isPublicApi = PUBLIC_API_PREFIXES.some((p) => pathname.startsWith(p));

  if (isPublicPage || isPublicApi) {
    return NextResponse.next();
  }

  // Cookie for the web app; `Authorization: Bearer` for the Android app,
  // which has no reliable cookie jar across app restarts. See
  // lib/session.ts for the matching fallback used inside route handlers.
  const authHeader = req.headers.get("authorization");
  const bearer = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value ?? bearer;
  const session = token ? await verifySessionToken(token) : null;

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    }
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  // Run on everything except static assets/image optimisation files.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
