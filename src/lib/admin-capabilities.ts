/**
 * ADR 0398 (core #2464) — which Microsoft features this instance has
 * (`GET /api/v1/admin/capabilities`).
 *
 * The Directory, the tenant Teams sign-in, the Teams identity of an agent and
 * the Entra hints come from different plugins. The shell loads this summary
 * once and gates nav entries, tabs and sections on it, instead of every screen
 * asking its own route and rendering the refusal as a warning.
 *
 * Fail open: `null` means "not known" (older kernel, network, 5xx), and every
 * flag reads as present then, so a UI ahead of its kernel shows what it showed
 * before instead of hiding a working feature. The flags gate presentation
 * only; each kernel route keeps its own check.
 *
 * Fetched like `core/navigation.ts`: server-side from the admin layout with the
 * session cookie forwarded, client-side through `/bot-api`.
 */

import { cache } from "react";

export const CAPABILITY_KEYS = [
  "teamsChannel",
  "teamsProvisioner",
  "teamsSignIn",
  "entraDirectory",
  "entraSignIn",
] as const;

export type CapabilityKey = (typeof CAPABILITY_KEYS)[number];

export type AdminCapabilities = Readonly<Record<CapabilityKey, boolean>>;

function botApi(path: string): string {
  if (typeof window !== "undefined") return `/bot-api${path}`;
  const base = process.env["MIDDLEWARE_URL"] ?? "http://localhost:3979";
  return `${base}/api${path}`;
}

async function forwardCookieHeader(): Promise<Record<string, string>> {
  if (typeof window !== "undefined") return {};
  const mod = await import("next/headers").catch(() => null);
  if (!mod) return {};
  const jar = await mod.cookies().catch(() => null);
  const cookieHeader = jar
    ?.getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  return cookieHeader ? { cookie: cookieHeader } : {};
}

/**
 * Defensive parse: anything but an object of five booleans is "not known".
 * A partial answer is not trusted flag by flag, because a missing flag would
 * otherwise read as "absent" and hide a feature.
 */
export function parseCapabilities(payload: unknown): AdminCapabilities | null {
  if (typeof payload !== "object" || payload === null) return null;
  const raw = (payload as { capabilities?: unknown }).capabilities;
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (!CAPABILITY_KEYS.every((key) => typeof record[key] === "boolean")) {
    return null;
  }
  return Object.fromEntries(
    CAPABILITY_KEYS.map((key) => [key, record[key] as boolean]),
  ) as AdminCapabilities;
}

/** Whether a feature may be shown; unknown capabilities fail open. */
export function hasCapability(
  capabilities: AdminCapabilities | null,
  key: CapabilityKey,
): boolean {
  return capabilities === null ? true : capabilities[key];
}

/** Same bound as the nav lookup: this runs in the layout of every page. */
const CAPABILITIES_FETCH_TIMEOUT_MS = 2_000;

/** Never throws: every failure is `null` (not known). */
export const fetchAdminCapabilities: () => Promise<AdminCapabilities | null> =
  cache(async (): Promise<AdminCapabilities | null> => {
    const res = await fetch(botApi("/v1/admin/capabilities"), {
      headers: await forwardCookieHeader(),
      cache: "no-store",
      signal: AbortSignal.timeout(CAPABILITIES_FETCH_TIMEOUT_MS),
    }).catch(() => null);
    if (!res?.ok) return null;
    const body = (await res.json().catch(() => null)) as unknown;
    return parseCapabilities(body);
  });

/**
 * Where the old `/agents/teams` link lands. The Teams sign-in section on
 * `/access/auth` is gated on `teamsProvisioner`, not `teamsSignIn`: a
 * connector too old for the delegated sign-in still needs its upgrade hint
 * there. Without the connector the anchor does not exist.
 */
export function teamsSignInHref(
  capabilities: AdminCapabilities | null,
): string {
  return hasCapability(capabilities, "teamsProvisioner")
    ? "/access/auth#teams"
    : "/access/auth";
}

/** The plugins Teams needs (ADR 0412 in the core), by catalogue id. */
export const TEAMS_PLUGINS = {
  channel: "@idaria/channel-teams",
  connector: "@idaria/integration-microsoft365",
} as const;

export type TeamsPlugin = keyof typeof TEAMS_PLUGINS;

/**
 * ADR 0412 — what the "Connect Microsoft Teams" card links to, `null` when
 * no card shows. It shows exactly where ADR 0398 hides the Teams surfaces:
 * when the summary says `teamsProvisioner` is `false`. A summary that is not
 * known shows the surfaces (fail open), so no card. The channel plugin is
 * linked only while no plugin serves the Teams channel (`teamsChannel` says
 * exactly that). The connector is linked always: `teamsProvisioner` is also
 * false when it is installed but inactive or the kernel lacks its database,
 * which the flags cannot tell apart, and its catalogue entry shows which.
 */
export function connectTeamsLinks(
  capabilities: AdminCapabilities | null,
): TeamsPlugin[] | null {
  if (capabilities === null || capabilities.teamsProvisioner) return null;
  return capabilities.teamsChannel ? ["connector"] : ["channel", "connector"];
}
