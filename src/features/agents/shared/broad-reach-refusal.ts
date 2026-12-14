import { BROAD_REACH_CONFIRMATION_REQUIRED } from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

/**
 * Why the kernel asks. `grant` / `default_agent`: the agent would reach every
 * connected system (#2054). The team cases: everyone may use a lead, and gets
 * through it what a member delivers with its own rights.
 */
export type BroadReachChange =
  | "grant"
  | "default_agent"
  | "team_member"
  | "lead_available_to_everyone"
  | "member_grant";

const CHANGES: readonly BroadReachChange[] = [
  "grant",
  "default_agent",
  "team_member",
  "lead_available_to_everyone",
  "member_grant",
];

/**
 * ADR-0401 — a system as the confirmation shows it: what it is reached for.
 * `read`/`write` are absent on an older middleware.
 */
export interface SystemAccess {
  name: string;
  read?: boolean;
  write?: boolean;
}

/** A member of a team and what everyone would reach through its lead. */
export interface TeamExposure {
  member: string;
  /** Grants beyond the base modules (`plugin:<id>`, `mcp:<server>/<tool>`). */
  grants: string[];
  /** Names of the systems these grants open. */
  systems: string[];
  /** The same systems with what each is reached for (ADR-0401). */
  systemAccess: SystemAccess[];
}

/** One thing the write opens, as the kernel names it. */
export interface BroadReachCheck {
  slug: string;
  change: BroadReachChange;
  connectedSystems: number;
  systems: string[];
  /** The same systems with what each is reached for (ADR-0401). */
  systemAccess: SystemAccess[];
  /** #2423 — names of the kernel capabilities the reach holds; empty on an older middleware. */
  capabilities: string[];
  /** Team cases: the leads everyone may use, or will by this write. */
  leads: string[];
  /** Team cases: per member what everyone would reach. */
  exposed: TeamExposure[];
  /**
   * ADR-0410 — `default_agent`: the entry the confirmation binds (`null` =
   * everyone / every channel). Absent on other checks and an older kernel.
   */
  target?: { principal: string | null; channelType: string | null };
}

/**
 * The 409 of a write the administrator has to confirm before it is made. One
 * confirmation passes every check of the write, so `checks` holds all of
 * them and the dialog shows each. The first one is also on the refusal
 * itself, as a kernel that names only one sends it.
 */
export interface BroadReachRefusal extends BroadReachCheck {
  checks: BroadReachCheck[];
  /**
   * What the confirmation sends back, so the kernel can tell whether what it
   * would do then is still what was shown. Opaque; absent on a kernel that
   * sends none.
   */
  confirmToken?: string;
  /** The state changed since an earlier refusal was confirmed: this one is new. */
  stale: boolean;
}

/** Whether a check is about a team opening a member to everyone. */
export function isTeamReach(check: BroadReachCheck): boolean {
  return check.change !== "grant" && check.change !== "default_agent";
}

/** The refusal's details, or `null` when `error` is not that refusal. */
export function broadReachRefusalOf(error: unknown): BroadReachRefusal | null {
  if (
    !(error instanceof ApiError) ||
    error.code !== BROAD_REACH_CONFIRMATION_REQUIRED
  ) {
    return null;
  }
  const body = parseBody(error.body);
  const first = checkOf(body);
  // `changes`: every check that applies. A kernel without it names one.
  const all = list(body["changes"]).filter(isRecord).map(checkOf);
  const token = body["confirmToken"];
  return {
    ...first,
    checks: all.length > 0 ? all : [first],
    ...(typeof token === "string" && token !== ""
      ? { confirmToken: token }
      : {}),
    stale: body["staleConfirmation"] === true,
  };
}

function checkOf(body: Record<string, unknown>): BroadReachCheck {
  const reach = isRecord(body["reach"]) ? body["reach"] : {};
  const change = CHANGES.find((entry) => entry === body["change"]) ?? "grant";
  const lead = typeof body["lead"] === "string" ? [body["lead"]] : [];
  return {
    slug: typeof body["slug"] === "string" ? body["slug"] : "",
    change,
    connectedSystems:
      typeof reach["connected_systems"] === "number"
        ? reach["connected_systems"]
        : 0,
    systems: names(reach["systems"]),
    systemAccess: accessOf(reach["systems"]),
    capabilities: names(reach["kernel_capabilities"]),
    leads: [...lead, ...strings(body["leads"])],
    exposed: list(body["exposed"])
      .filter(isRecord)
      .map((entry) => ({
        member: typeof entry["member"] === "string" ? entry["member"] : "",
        grants: strings(entry["grants"]),
        systems: names(entry["systems"]),
        systemAccess: accessOf(entry["systems"]),
      }))
      .filter((entry) => entry.member !== ""),
    ...targetOf(body),
  };
}

function targetOf(
  body: Record<string, unknown>,
): Pick<BroadReachCheck, "target"> {
  const target = body["target"];
  if (body["change"] !== "default_agent" || !isRecord(target)) return {};
  const text = (value: unknown) =>
    typeof value === "string" && value !== "" ? value : null;
  return {
    target: {
      principal: text(target["principal"]),
      channelType: text(target["channel_type"]),
    },
  };
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const strings = (value: unknown): string[] =>
  list(value).filter((entry): entry is string => typeof entry === "string");

/** The `name` of every `{ name }` in a list. */
const names = (value: unknown): string[] =>
  list(value)
    .map((entry) => (isRecord(entry) ? entry["name"] : undefined))
    .filter((name): name is string => typeof name === "string");

/** Every `{ name, read?, write? }` in a list. */
const accessOf = (value: unknown): SystemAccess[] =>
  list(value)
    .filter(isRecord)
    .filter((entry) => typeof entry["name"] === "string")
    .map((entry) => ({
      name: entry["name"] as string,
      ...(typeof entry["read"] === "boolean" ? { read: entry["read"] } : {}),
      ...(typeof entry["write"] === "boolean" ? { write: entry["write"] } : {}),
    }));

/** Which text a system gets in the confirmation: written, read, or not stated. */
export function accessKind(
  system: SystemAccess,
): "writes" | "reads" | "unknown" {
  if (system.write === true) return "writes";
  if (system.read === true) return "reads";
  return "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseBody(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const PLUGIN_GRANT = "plugin:";
const KERNEL_GRANT = "kernel:";

/** #2423 — a kernel capability grant (`plugin:kernel:<capability>` or `kernel:<capability>`). */
export function isKernelGrant(grant: string): boolean {
  const id = grant.startsWith(PLUGIN_GRANT)
    ? grant.slice(PLUGIN_GRANT.length)
    : grant;
  return id.startsWith(KERNEL_GRANT);
}

/**
 * #2423 — what everyone would reach through one exposed member: the systems,
 * and the kernel capabilities next to them (they open no system); only the
 * grants when neither is named.
 */
export function exposureLabels(
  entry: TeamExposure,
  pluginNames: ReadonlyMap<string, string>,
  systemLabel: (system: SystemAccess) => string = (system) => system.name,
): string[] {
  const capabilities = entry.grants
    .filter(isKernelGrant)
    .map((grant) => grantLabel(grant, pluginNames));
  const systems =
    entry.systemAccess.length > 0
      ? entry.systemAccess.map(systemLabel)
      : entry.systems;
  const named = [...systems, ...capabilities];
  return named.length > 0
    ? named
    : entry.grants.map((grant) => grantLabel(grant, pluginNames));
}

/**
 * A grant as the kernel names it (`plugin:<id>`, `mcp:<server>/<tool>`) in
 * the words the admin shows elsewhere: the plugin's name. A grant nothing is
 * known about stays as it is.
 */
export function grantLabel(
  grant: string,
  pluginNames: ReadonlyMap<string, string>,
): string {
  if (!grant.startsWith(PLUGIN_GRANT)) return grant;
  return pluginNames.get(grant.slice(PLUGIN_GRANT.length)) ?? grant;
}
