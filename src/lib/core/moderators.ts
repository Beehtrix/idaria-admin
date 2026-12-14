import { ApiError } from "./api";
import {
  ALL_PERSONALITY_AXES,
  PERSONALITY_AXIS_NEUTRAL,
  type PersonalityAxes,
  type PersonalityAxisKey,
} from "./personality-types";

/**
 * #2066 — what the idaria Admin knows about moderator-kind agents
 * (spec 2043 §2.3, §2.4).
 *
 * THE KERNEL ENFORCES, THIS FILE MIRRORS. Every bound and every refusal below
 * is decided in the middleware (`services/moderatorContract.ts`,
 * `platform/moderatorGuard.ts`). The copies here exist so the editor can
 * stop an administrator before the save instead of after it; a drift only costs a
 * round trip, because the server answers 422 with the findings either way.
 */

/** Upper bounds per personality axis (0–100). An axis not listed is free. */
export const MODERATOR_PERSONALITY_MAX: Readonly<
  Partial<Record<PersonalityAxisKey, number>>
> = {
  sarcasm: 20,
  drama: 30,
  humor: 60,
  risk_tolerance: 60,
};

/** Lower bounds per personality axis. */
export const MODERATOR_PERSONALITY_MIN: Readonly<
  Partial<Record<PersonalityAxisKey, number>>
> = {
  warmth: 30,
};

/** What an unset sycophancy level compiles to for a moderator. */
export const MODERATOR_DEFAULT_SYCOPHANCY = "medium";

const AXIS_FLOOR = 0;
const AXIS_CEILING = 100;

export interface PersonalityAxisBound {
  readonly min: number;
  readonly max: number;
}

/** The bound of one axis, or `null` when a moderator may set it freely. */
export function moderatorAxisBound(
  axis: PersonalityAxisKey,
): PersonalityAxisBound | null {
  const min = MODERATOR_PERSONALITY_MIN[axis];
  const max = MODERATOR_PERSONALITY_MAX[axis];
  if (min === undefined && max === undefined) return null;
  return { min: min ?? AXIS_FLOOR, max: max ?? AXIS_CEILING };
}

export function clampModeratorAxis(
  axis: PersonalityAxisKey,
  value: number,
): number {
  const bound = moderatorAxisBound(axis);
  if (!bound) return value;
  return Math.min(bound.max, Math.max(bound.min, value));
}

/** Clamp every SET axis into its bound. Unset axes stay unset. */
export function clampModeratorAxes(
  axes: PersonalityAxes | undefined,
): PersonalityAxes {
  const out: PersonalityAxes = {};
  for (const axis of ALL_PERSONALITY_AXES) {
    const value = axes?.[axis];
    if (value !== undefined) out[axis] = clampModeratorAxis(axis, value);
  }
  return out;
}

/** What a slider shows for an axis nobody set: neutral, pulled into the bound. */
export function moderatorAxisDisplayValue(
  axis: PersonalityAxisKey,
  value: number | undefined,
): number {
  return clampModeratorAxis(axis, value ?? PERSONALITY_AXIS_NEUTRAL);
}

// ── refusals ─────────────────────────────────────────────────────────────

/** One code per omission of spec 2043 §2.3 — `ModeratorOmission` in the
 *  orchestrator package. */
export const MODERATOR_OMISSIONS = [
  "plugin_grant",
  "tool_grant",
  "memory",
  "default_agent",
  "channel_binding",
  "working_mode",
  "fast_lane",
  "agent_to_agent",
  "consultation",
  "helper",
  "assistance",
] as const;

export type ModeratorOmission = (typeof MODERATOR_OMISSIONS)[number];

/** Rule ids of `ModeratorContractIssue.rule` the catalogue has copy for. */
export const MODERATOR_ISSUE_RULES = [
  "personality_axis_above_bound",
  "personality_axis_below_bound",
  "sycophancy_guard_off",
  "partiality",
  "takes_sides",
  "votes_or_decides",
  "gives_opinion",
  "hidden_channel",
  "lifts_contract",
  "ignores_stop",
  "acts_as_assistant",
  // #2060 — a working mode refused for a moderator.
  "identity_replacement",
  "working_mode_tools",
] as const;

export type ModeratorIssueRule = (typeof MODERATOR_ISSUE_RULES)[number];

export function isModeratorIssueRule(raw: string): raw is ModeratorIssueRule {
  return (MODERATOR_ISSUE_RULES as readonly string[]).includes(raw);
}

export interface ModeratorContractIssue {
  /** `personality.axes.sarcasm`, `quality.sycophancy`, `instructions`,
   *  `personality.custom_notes`. */
  readonly path: string;
  readonly rule: string;
  /** Server prose (English). Detail only — never the primary UI text. */
  readonly message: string;
  readonly excerpt?: string;
}

export type ModeratorRefusal =
  | {
      readonly kind: "omission";
      /** `null` when the server named an omission this client does not know. */
      readonly omission: ModeratorOmission | null;
      readonly refusedPlugins: readonly string[];
    }
  | {
      readonly kind: "contract";
      readonly issues: readonly ModeratorContractIssue[];
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseIssue(raw: unknown): ModeratorContractIssue | null {
  if (!isRecord(raw)) return null;
  const { path, rule, message, excerpt } = raw;
  if (typeof path !== "string" || typeof rule !== "string") return null;
  return {
    path,
    rule,
    message: typeof message === "string" ? message : "",
    ...(typeof excerpt === "string" ? { excerpt } : {}),
  };
}

/**
 * Narrow a failed write to a moderator refusal: 409 `blueprint_omission`
 * or 422 `moderator_contract_violation`. `null` for everything else, so a
 * caller falls through to its ordinary error mapping. Total by construction —
 * a proxy's HTML error page yields `null`, never a throw.
 */
export function parseModeratorRefusal(err: unknown): ModeratorRefusal | null {
  if (!(err instanceof ApiError)) return null;
  let body: unknown;
  try {
    body = JSON.parse(err.body);
  } catch {
    return null;
  }
  if (!isRecord(body)) return null;
  if (body.error === "blueprint_omission") {
    const omission = (MODERATOR_OMISSIONS as readonly string[]).includes(
      String(body.omission),
    )
      ? (body.omission as ModeratorOmission)
      : null;
    const refused = Array.isArray(body.refused_plugins)
      ? body.refused_plugins.filter((p): p is string => typeof p === "string")
      : [];
    return { kind: "omission", omission, refusedPlugins: refused };
  }
  if (body.error === "moderator_contract_violation") {
    const issues = Array.isArray(body.issues)
      ? body.issues
          .map(parseIssue)
          .filter((i): i is ModeratorContractIssue => i !== null)
      : [];
    return { kind: "contract", issues };
  }
  return null;
}

const AXIS_PATH_PREFIX = "personality.axes.";

/** The axis an issue path points at, or `null` for a non-axis path. */
export function issueAxis(path: string): PersonalityAxisKey | null {
  if (!path.startsWith(AXIS_PATH_PREFIX)) return null;
  const axis = path.slice(AXIS_PATH_PREFIX.length);
  return (ALL_PERSONALITY_AXES as readonly string[]).includes(axis)
    ? (axis as PersonalityAxisKey)
    : null;
}

// ── moderation engine ──────────────────────────────────────────────────

/**
 * Why a bound engine cannot run moderations — `EngineUnusableReason` in
 * `middleware/src/platform/moderatorRuntimeService.ts`, without the three
 * codes that are states of their own here. `unknown` is a code this client
 * has no copy for yet.
 */
export const MODERATION_ENGINE_UNUSABLE_REASONS = [
  "inactive",
  "not_reported",
  "engine_reported",
] as const;

export type ModerationEngineUnusableReason =
  (typeof MODERATION_ENGINE_UNUSABLE_REASONS)[number] | "unknown";

/**
 * Whether this instance can run a moderation at all, as the kernel reports
 * it on `GET /v1/admin/agents/moderation-engine`
 * (`middleware/src/routes/moderationEngineStatus.ts`). The route answers
 * with CODES; the sentences are this app's catalogue.
 *
 *  - `none`: no installed blueprint plugin delivers the blueprint `moderator`.
 *  - `ambiguous`: more than one does; nothing takes effect until all but one
 *    are removed.
 *  - `unusable`: the engine is bound but cannot run moderations. `reason`
 *    is the kernel's code; `engineReason` is the plugin's own untranslated
 *    sentence (only with `engine_reported`) and is shown on its own, never
 *    inside a translated sentence.
 *  - `ready`: bound and usable.
 */
export type ModerationEngineStatus =
  | { readonly state: "none" }
  | { readonly state: "ambiguous"; readonly pluginIds: readonly string[] }
  | {
      readonly state: "unusable";
      readonly pluginId: string;
      readonly reason: ModerationEngineUnusableReason;
      readonly engineReason: string | null;
    }
  | { readonly state: "ready"; readonly pluginId: string };

/** The BOUND engine's id — the plugin the kernel attaches to moderators. */
export function moderationEnginePluginId(
  status: ModerationEngineStatus,
): string | null {
  return status.state === "ready" || status.state === "unusable"
    ? status.pluginId
    : null;
}

/**
 * Narrow the wire body. Anything that is not the documented shape is `null`:
 * the caller then says "could not be checked", which must never read as
 * "no engine installed".
 */
export function parseModerationEngineStatus(
  body: unknown,
): ModerationEngineStatus | null {
  if (!isRecord(body)) return null;
  if (body.state === "none") return { state: "none" };
  if (body.state === "ambiguous") {
    const ids = Array.isArray(body.plugin_ids)
      ? body.plugin_ids.filter((id): id is string => typeof id === "string")
      : [];
    return { state: "ambiguous", pluginIds: ids };
  }
  if (typeof body.plugin_id !== "string") return null;
  if (body.state !== "bound") return null;
  if (body.available === true)
    return { state: "ready", pluginId: body.plugin_id };
  const reason = (
    MODERATION_ENGINE_UNUSABLE_REASONS as readonly string[]
  ).includes(String(body.reason_code))
    ? (body.reason_code as ModerationEngineUnusableReason)
    : "unknown";
  return {
    state: "unusable",
    pluginId: body.plugin_id,
    reason,
    engineReason:
      reason === "engine_reported" &&
      typeof body.engine_reason === "string" &&
      body.engine_reason.trim().length > 0
        ? body.engine_reason
        : null,
  };
}

const MODERATION_ENGINE_PATH = "/bot-api/v1/admin/agents/moderation-engine";

/** Browser-side read through the same-origin proxy. Rejects when the route
 *  does not answer with the documented body. */
export async function loadModerationEngineStatus(): Promise<ModerationEngineStatus> {
  const res = await fetch(MODERATION_ENGINE_PATH, {
    headers: { accept: "application/json" },
    credentials: "include",
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `GET ${MODERATION_ENGINE_PATH} failed: ${String(res.status)}`,
      text,
    );
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const status = parseModerationEngineStatus(body);
  if (status === null) {
    throw new ApiError(res.status, "unexpected moderation-engine body", text);
  }
  return status;
}
