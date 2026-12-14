import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { proxy } from "@/proxy";

/**
 * The administrator front's login gate (`src/proxy.ts`). `isPublicPath` is the only
 * way past it without a session, so these cases pin the allowlist from both
 * sides: what passes, and the near-misses that must not ride along.
 *
 * Pass-through is what Next's router reads: `NextResponse.next()` stamps
 * `x-middleware-next: 1` and sets no `Location`. The cookie is a hand-made
 * three-segment JWT; the gate decodes `exp` only.
 */

const ORIGIN = "http://admin.local";
const SESSION_COOKIE = "idaria_session";

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/** A synthetic session token whose `exp` lies `secondsFromNow` away. */
function sessionToken(secondsFromNow: number): string {
  const exp = Math.floor(Date.now() / 1000) + secondsFromNow;
  return `${base64url({ alg: "HS512", typ: "JWT" })}.${base64url({ exp })}.sig`;
}

function request(path: string, token?: string): NextRequest {
  return new NextRequest(
    `${ORIGIN}${path}`,
    token === undefined
      ? undefined
      : { headers: { cookie: `${SESSION_COOKIE}=${token}` } },
  );
}

function expectPassThrough(res: Response): void {
  expect(res.status).toBe(200);
  expect(res.headers.get("x-middleware-next")).toBe("1");
  expect(res.headers.get("location")).toBeNull();
}

function expectLoginRedirect(res: Response): void {
  expect(res.status).toBe(302);
  expect(res.headers.get("x-middleware-next")).toBeNull();
  expect(res.headers.get("location")).toMatch(
    /^http:\/\/admin\.local\/login\?return=/,
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("proxy: public allowlist", () => {
  it.each([
    "/login",
    "/setup",
    "/bot-api/v1/auth/providers",
    "/_next/webpack-hmr",
    "/health",
    "/favicon.ico",
    "/icon.svg",
    "/fonts/geist-mono.woff2",
    "/.well-known/idaria-ui",
    "/pairing-discovery",
    "/p/teams-tab/x",
  ])("%s passes without a cookie", (path) => {
    const res = proxy(request(path));
    expectPassThrough(res);
    // Public paths short-circuit before the session branch.
    expect(res.headers.get("x-middleware-request-x-pathname")).toBeNull();
  });

  it.each([
    "/login/x",
    "/loginx",
    "/setup/x",
    "/health/x",
    "/healthz",
    "/bot-api/v1/auth",
    "/bot-api/v1/authx/y",
    "/bot-api/v1/agents",
    "/favicon.icox",
    "/icon.svg/x",
    "/icon.svgx",
    "/icon.png",
    "/font/x.woff2",
    "/fontsx/a",
    "/fonts",
    "/p",
    "/px/a",
    "/_nextx/a",
  ])("near miss %s redirects to /login", (path) => {
    expectLoginRedirect(proxy(request(path)));
  });

  it.each([
    "/pairing-discovery/x",
    "/pairing-discoveryx",
    "/.well-known/idaria-ui/x",
    "/.well-known/idaria-uix",
    "/.well-known/other",
  ])("pairing path %s is exact-match only", (path) => {
    expectLoginRedirect(proxy(request(path)));
  });
});

describe("proxy: /fonts/ prefix cannot climb out", () => {
  it.each([
    "/fonts/../x",
    "/fonts/../bot-api/v1/agents",
    "/fonts/%2e%2e/bot-api/x",
    "/fonts/%2E%2E/x",
    "/fonts/..%2fx",
    "/fonts/a%2fb",
    "/fonts/a/../../x",
  ])("%s is gated", (path) => {
    expectLoginRedirect(proxy(request(path)));
  });
});

describe("proxy: /design-kit/ is public outside production only", () => {
  it("passes in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expectPassThrough(proxy(request("/design-kit/verhalten")));
  });

  it("passes in test", () => {
    vi.stubEnv("NODE_ENV", "test");
    expectPassThrough(proxy(request("/design-kit/verhalten")));
  });

  it("is gated in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    expectLoginRedirect(proxy(request("/design-kit/verhalten")));
  });

  it("is not a prefix of its siblings in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expectLoginRedirect(proxy(request("/design-kitx/a")));
    expectLoginRedirect(proxy(request("/design-kit")));
    expectLoginRedirect(proxy(request("/design-preview/login")));
  });
});

describe("proxy: admin routes need a fresh session", () => {
  it.each([
    ["/", "http://admin.local/login?return=%2F"],
    [
      "/admin/agents?tab=1",
      "http://admin.local/login?return=%2Fadmin%2Fagents%3Ftab%3D1",
    ],
    [
      "/bot-api/v1/agents",
      "http://admin.local/login?return=%2Fbot-api%2Fv1%2Fagents",
    ],
    ["/store", "http://admin.local/login?return=%2Fstore"],
  ])("%s without a cookie redirects to /login", (path, location) => {
    const res = proxy(request(path));
    expectLoginRedirect(res);
    expect(res.headers.get("location")).toBe(location);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it.each(["/", "/admin/agents?tab=1", "/bot-api/v1/agents", "/store"])(
    "%s with an expired cookie redirects to /login and deletes the cookie",
    (path) => {
      const res = proxy(request(path, sessionToken(-60)));
      expectLoginRedirect(res);
      expect(res.headers.get("set-cookie")).toMatch(/^idaria_session=;/);
      expect(res.headers.get("set-cookie")).toMatch(/1970/);
    },
  );

  it("a malformed cookie counts as no session and is deleted", () => {
    const res = proxy(request("/admin", "not-a-jwt"));
    expectLoginRedirect(res);
    expect(res.headers.get("set-cookie")).toMatch(/^idaria_session=;/);
  });

  it("a cookie without exp counts as no session", () => {
    const token = `${base64url({ alg: "HS512" })}.${base64url({})}.sig`;
    expectLoginRedirect(proxy(request("/admin", token)));
  });

  it("an expired cookie on a public path is ignored, not deleted", () => {
    const res = proxy(request("/login", sessionToken(-60)));
    expectPassThrough(res);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("a fresh session passes and carries x-pathname", () => {
    const res = proxy(request("/admin", sessionToken(3600)));
    expectPassThrough(res);
    expect(res.headers.get("x-middleware-request-x-pathname")).toBe("/admin");
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});

describe("proxy: security headers", () => {
  it("are applied to a passed admin page", () => {
    const res = proxy(request("/admin", sessionToken(3600)));
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).not.toBeNull();
  });

  it("are applied to the login redirect", () => {
    const res = proxy(request("/admin"));
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("are left off /p/ and /bot-api/", () => {
    expect(
      proxy(request("/p/x")).headers.get("x-content-type-options"),
    ).toBeNull();
    expect(
      proxy(request("/bot-api/v1/auth/providers")).headers.get(
        "x-content-type-options",
      ),
    ).toBeNull();
  });
});
