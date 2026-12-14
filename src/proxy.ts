import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

import {
  PAIRING_DISCOVERY_HANDLER_PATH,
  PAIRING_DISCOVERY_WELL_KNOWN_PATH,
} from "@/lib/core/pairing-discovery-paths";
import { applyAdminUiSecurityHeaders } from "@/lib/core/security-headers";
import { isFreshSessionToken, SESSION_COOKIE } from "@/lib/core/session-token";

/**
 * Next.js proxy — gates every page + API call on the Admin UI.
 *
 * This is the Next 16 `proxy.ts` file convention (the successor to the
 * deprecated `middleware.ts`). The proxy convention runs on the Node.js
 * runtime; this gate uses only runtime-agnostic APIs (cookie read, base64
 * decode, JSON parse) so the Node runtime is a non-issue.
 *
 * Public without a session (exactly this list, nothing else):
 *   - `/login`, `/setup` (exact).
 *   - `/bot-api/v1/auth/` prefix: login, logout and callback endpoints.
 *   - `/_next/` prefix: Next's own assets and HMR.
 *   - `/health` (exact): liveness target, answers before any login.
 *   - `/favicon.ico` and `/icon.svg` (exact).
 *   - `/fonts/` prefix: the webfont, needed on /login and /setup. A path with
 *     `..` or a percent escape is not public.
 *   - `/design-kit/` prefix, only when `NODE_ENV !== "production"`. The
 *     routes do not exist in a production build (`*.dev.tsx` page files).
 *   - `/.well-known/idaria-ui` and `/pairing-discovery` (exact): the pairing
 *     descriptor a desktop client reads before it has a session. It carries
 *     nothing the middleware does not already serve without one.
 *   - `/p/` prefix: plugin-served UI surfaces; the middleware enforces the
 *     session on those routes.
 *
 * Everything else requires an `idaria_session` cookie carrying an unexpired
 * JWT. We decode-only (no signature verify, the backend's `requireAuth` is
 * the authoritative check), so a stale/expired or malformed cookie is
 * deleted and bounces to `/login?return=<encoded original path>` instead of
 * rendering a broken page that 401s on every API call.
 *
 * Every response on an administrator route also carries the security headers from
 * `app/_lib/securityHeaders.ts` (frame policy, nosniff, Referrer-Policy),
 * set here per request so `UI_FRAME_ANCESTORS` works on a prebuilt image.
 * `/p/*` and `/bot-api/*` are left untouched; that module explains why.
 */
export function proxy(req: NextRequest): NextResponse {
  return applyAdminUiSecurityHeaders(req.nextUrl.pathname, gateRequest(req));
}

function gateRequest(req: NextRequest): NextResponse {
  const { pathname, search } = req.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const sessionCookie = req.cookies.get(SESSION_COOKIE);
  if (isFreshSessionToken(sessionCookie?.value)) {
    const forwarded = new Headers(req.headers);
    forwarded.set("x-pathname", pathname);
    return NextResponse.next({ request: { headers: forwarded } });
  }

  const returnPath = pathname + search;
  const loginUrl = new URL("/login", req.url);
  loginUrl.searchParams.set("return", returnPath);
  const response = NextResponse.redirect(loginUrl, 302);
  if (sessionCookie?.value) {
    response.cookies.delete(SESSION_COOKIE);
  }
  return response;
}

/** `/fonts/<file>`, never a path that could climb out of the prefix. */
function isFontPath(pathname: string): boolean {
  return (
    pathname.startsWith("/fonts/") &&
    !pathname.includes("..") &&
    !pathname.includes("%")
  );
}

function isPublicPath(pathname: string): boolean {
  if (pathname === "/login") return true;
  if (pathname === "/setup") return true;
  if (pathname.startsWith("/bot-api/v1/auth/")) return true;
  if (pathname.startsWith("/_next/")) return true;
  // Fly.io health-check target — must be un-gated so a cold machine can
  // answer 200 before the first user has logged in.
  if (pathname === "/health") return true;
  if (pathname === "/favicon.ico") return true;
  if (pathname === "/icon.svg") return true;
  // Webfont for every page, including /login and /setup before a session.
  if (isFontPath(pathname)) return true;
  // Component kit check pages: no data behind them, and they answer 404 in a
  // production build. Open in dev so the pixel comparison needs no session.
  if (
    process.env.NODE_ENV !== "production" &&
    pathname.startsWith("/design-kit/")
  ) {
    return true;
  }
  // Pairing discovery (#293). A desktop client reads this descriptor before
  // it has a session; the descriptor is what tells it where to sign in. It
  // is not confidential: the middleware serves a descriptor of the same shape
  // without auth (outside its `/api` gate), and the provider list inside it is
  // already public here through `/bot-api/v1/auth/providers`. The proxy runs
  // before the next.config.ts rewrite, so it sees the canonical path; the
  // handler path is reachable directly as well. Exact match only, never a
  // prefix: every other `/.well-known/*` path stays gated.
  if (pathname === PAIRING_DISCOVERY_WELL_KNOWN_PATH) return true;
  if (pathname === PAIRING_DISCOVERY_HANDLER_PATH) return true;
  // Plugin-served UI surfaces (Teams Tabs iframe these from the bot-app
  // shell; there is no idaria_session cookie in that context, only a
  // Teams SSO token in the iframe runtime). The route handler
  // `src/app/p/[[...path]]/route.ts` forwards `/p/*` to the kernel, which
  // enforces the session on every `auth: 'session'` plugin route (#1596)
  // and answers 401 JSON.
  // Bouncing to /login here would render the administrator login form inside
  // the Tab iframe.
  if (pathname.startsWith("/p/")) return true;
  return false;
}

export const config = {
  // Run on every request path except the common static-asset shapes.
  // Keeping the matcher broad (with early `isPublicPath` returns above) is
  // less fragile than trying to enumerate every guarded page.
  matcher: ["/((?!_next/static|_next/image).*)"],
};
