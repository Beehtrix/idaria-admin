import type { PluginGrantsView } from "@/lib/core/api";

/**
 * ADR-0420 — the administrator's answer to `permissions.direct_messages`: which
 * agents may write to whom, how often and when. The kernel validates the
 * same bounds (`channels/adminDirectSend/policy.ts`); this module keeps
 * the editor inside them so a save is not refused for a typo.
 */

export const DAILY_LIMIT_PER_RECIPIENT_MAX = 5;
export const DAILY_LIMIT_TOTAL_MAX = 2000;
export const RATE_PER_MINUTE_DEFAULT = 30;
export const RATE_PER_MINUTE_MAX = 120;
export const MAX_LISTED_RECIPIENTS = 1000;
export const MAX_GRANTED_AGENTS = 20;

/** 1 = Monday … 7 = Sunday, as the kernel counts. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7];

export type DeliveryWindow = {
  timezone: string;
  weekdays: Weekday[];
  /** local wall time, `HH:MM`. */
  from: string;
  until: string;
};

/** The policy as the grants view shows it (snake_case). */
export type DirectMessagePolicyView = {
  channel_types: string[];
  agents: string[];
  recipients: { mode: "list"; person_ids: string[] } | { mode: "directory" };
  daily_limit_per_recipient: number;
  daily_limit_total: number | null;
  rate_per_minute: number;
  window: DeliveryWindow;
};

export type DirectMessagesGrantView = {
  /** `permissions.direct_messages` of the installed manifest. */
  declared: { channels: string[]; reason: string } | null;
  /** The policy on record; `null` = nothing granted. */
  granted: DirectMessagePolicyView | null;
  granted_by: string | null;
  granted_at: string | null;
  /** A row the kernel cannot read: nothing is in effect. */
  unreadable: boolean;
};

/** The grants view of a kernel that knows direct messages. */
export type GrantsViewWithDirectMessages = PluginGrantsView & {
  direct_messages?: DirectMessagesGrantView;
};

/** What the editor holds. */
export type PolicyDraft = {
  /** `false` = no grant (a save revokes one on record). */
  enabled: boolean;
  channelTypes: string[];
  agents: string[];
  mode: "list" | "directory";
  personIds: string[];
  dailyLimitPerRecipient: number;
  /** `null` = none; required for `directory`. */
  dailyLimitTotal: number | null;
  ratePerMinute: number;
  window: DeliveryWindow;
};

/**
 * `direct_messages` of a `PUT …/grants`: `null` revokes. Without `window`
 * the kernel grants its default window in the instance's zone.
 */
export type PolicyPayload = {
  channel_types: string[];
  agents: string[];
  recipients: { mode: "list"; person_ids: string[] } | { mode: "directory" };
  daily_limit_per_recipient: number;
  daily_limit_total?: number;
  rate_per_minute: number;
  window?: DeliveryWindow;
} | null;

/**
 * The zone of a window nobody chose yet. The grants view does not carry the
 * instance's zone, so the UI does not guess one (the browser's may differ):
 * the payload leaves `window` out and the kernel uses its own.
 */
export const INSTANCE_ZONE = "";

const DEFAULT_WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5];
const DEFAULT_FROM = "09:00";
const DEFAULT_UNTIL = "17:00";

/** Monday–Friday 09:00–17:00, as the kernel grants without a window. */
export function defaultWindow(
  timezone: string = INSTANCE_ZONE,
): DeliveryWindow {
  return {
    timezone,
    weekdays: [...DEFAULT_WEEKDAYS],
    from: DEFAULT_FROM,
    until: DEFAULT_UNTIL,
  };
}

function isDefaultHours(window: DeliveryWindow): boolean {
  return (
    window.from === DEFAULT_FROM &&
    window.until === DEFAULT_UNTIL &&
    JSON.stringify([...window.weekdays].sort((a, b) => a - b)) ===
      JSON.stringify(DEFAULT_WEEKDAYS)
  );
}

export function directMessagesOf(
  view: PluginGrantsView,
): DirectMessagesGrantView | null {
  return (view as GrantsViewWithDirectMessages).direct_messages ?? null;
}

/** `true` when the plugin asks for direct messages or a grant is on record. */
export function showsDirectMessages(view: PluginGrantsView): boolean {
  const dm = directMessagesOf(view);
  return dm !== null && (dm.declared !== null || dm.granted !== null);
}

/**
 * The editor's start: the policy on record, or a closed default whose
 * window stays the kernel's until the administrator changes it.
 */
export function draftOf(dm: DirectMessagesGrantView): PolicyDraft {
  const granted = dm.granted;
  if (!granted) {
    return {
      enabled: false,
      channelTypes: [],
      agents: [],
      mode: "list",
      personIds: [],
      dailyLimitPerRecipient: 1,
      dailyLimitTotal: null,
      ratePerMinute: RATE_PER_MINUTE_DEFAULT,
      window: defaultWindow(),
    };
  }
  return {
    enabled: true,
    channelTypes: [...granted.channel_types],
    agents: [...granted.agents],
    mode: granted.recipients.mode,
    personIds:
      granted.recipients.mode === "list"
        ? [...granted.recipients.person_ids]
        : [],
    dailyLimitPerRecipient: granted.daily_limit_per_recipient,
    dailyLimitTotal: granted.daily_limit_total,
    ratePerMinute: granted.rate_per_minute,
    window: { ...granted.window, weekdays: [...granted.window.weekdays] },
  };
}

export function payloadOf(draft: PolicyDraft): PolicyPayload {
  if (!draft.enabled) return null;
  return {
    channel_types: [...draft.channelTypes],
    agents: [...draft.agents],
    recipients:
      draft.mode === "directory"
        ? { mode: "directory" }
        : { mode: "list", person_ids: [...draft.personIds] },
    daily_limit_per_recipient: draft.dailyLimitPerRecipient,
    ...(draft.dailyLimitTotal !== null
      ? { daily_limit_total: draft.dailyLimitTotal }
      : {}),
    rate_per_minute: draft.ratePerMinute,
    ...(draft.window.timezone === INSTANCE_ZONE
      ? {}
      : {
          window: {
            ...draft.window,
            weekdays: [...draft.window.weekdays].sort((a, b) => a - b),
          },
        }),
  };
}

/** The payload of what is on record, to tell a change from none. */
function storedPayload(dm: DirectMessagesGrantView): PolicyPayload {
  return dm.granted ? payloadOf(draftOf(dm)) : null;
}

/**
 * `true` when saving would change the grant. An unreadable grant counts as
 * changed once the administrator touched the editor: saving writes a readable one.
 */
export function policyChanged(
  dm: DirectMessagesGrantView,
  draft: PolicyDraft,
): boolean {
  return JSON.stringify(storedPayload(dm)) !== JSON.stringify(payloadOf(draft));
}

export type PolicyProblem =
  | "total_required"
  | "total_range"
  | "per_recipient_range"
  | "rate_range"
  | "weekdays_empty"
  | "window_order"
  | "window_format"
  | "window_zone_required"
  | "channel_not_declared"
  | "too_many_recipients"
  | "too_many_agents";

const WALL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function inRange(value: number, max: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= max;
}

/**
 * What the kernel would refuse, in the order the editor shows it. With
 * `declaredChannels`, a granted channel the plugin no longer asks for has to
 * go before a save (the kernel refuses consent beyond the declaration).
 */
export function policyProblems(
  draft: PolicyDraft,
  declaredChannels?: readonly string[],
): PolicyProblem[] {
  if (!draft.enabled) return [];
  const problems: PolicyProblem[] = [];
  if (
    declaredChannels &&
    draft.channelTypes.some((type) => !declaredChannels.includes(type))
  ) {
    problems.push("channel_not_declared");
  }
  if (draft.mode === "directory" && draft.dailyLimitTotal === null) {
    problems.push("total_required");
  }
  if (
    draft.dailyLimitTotal !== null &&
    !inRange(draft.dailyLimitTotal, DAILY_LIMIT_TOTAL_MAX)
  ) {
    problems.push("total_range");
  }
  if (!inRange(draft.dailyLimitPerRecipient, DAILY_LIMIT_PER_RECIPIENT_MAX)) {
    problems.push("per_recipient_range");
  }
  if (!inRange(draft.ratePerMinute, RATE_PER_MINUTE_MAX)) {
    problems.push("rate_range");
  }
  if (draft.window.weekdays.length === 0) problems.push("weekdays_empty");
  if (
    !WALL_TIME.test(draft.window.from) ||
    !WALL_TIME.test(draft.window.until)
  ) {
    problems.push("window_format");
  } else if (draft.window.until <= draft.window.from) {
    problems.push("window_order");
  }
  // Changed hours need a zone: the instance's is not known here.
  if (
    draft.window.timezone === INSTANCE_ZONE &&
    !isDefaultHours(draft.window)
  ) {
    problems.push("window_zone_required");
  }
  if (draft.mode === "list" && draft.personIds.length > MAX_LISTED_RECIPIENTS) {
    problems.push("too_many_recipients");
  }
  if (draft.agents.length > MAX_GRANTED_AGENTS)
    problems.push("too_many_agents");
  return problems;
}

/** A limit change for the confirmation: from what is on record to the draft. */
export type LimitRaise = { from: number; to: number };

/**
 * What the administrator confirms before a save that lets the plugin reach more
 * of the directory (ADR-0420 names it in the audit row as well):
 * - `directory`: the whole directory is newly granted;
 * - `widened`: a directory grant on record gets more agents, more channels
 *   or higher limits.
 */
export type ReachConfirmation =
  | { kind: "directory" }
  | {
      kind: "widened";
      addedAgents: string[];
      addedChannels: string[];
      total: LimitRaise | null;
      perRecipient: LimitRaise | null;
    };

function raise(from: number | null, to: number | null): LimitRaise | null {
  // `null` on record means no total; nothing to raise from there.
  if (from === null || to === null || Number.isNaN(to)) return null;
  return to > from ? { from, to } : null;
}

export function reachConfirmation(
  dm: DirectMessagesGrantView,
  draft: PolicyDraft,
): ReachConfirmation | null {
  if (!draft.enabled || draft.mode !== "directory") return null;
  const granted = dm.granted;
  if (granted?.recipients.mode !== "directory") return { kind: "directory" };
  const addedAgents = draft.agents.filter(
    (slug) => !granted.agents.includes(slug),
  );
  const addedChannels = draft.channelTypes.filter(
    (type) => !granted.channel_types.includes(type),
  );
  const total = raise(granted.daily_limit_total, draft.dailyLimitTotal);
  const perRecipient = raise(
    granted.daily_limit_per_recipient,
    draft.dailyLimitPerRecipient,
  );
  const widened =
    addedAgents.length > 0 ||
    addedChannels.length > 0 ||
    total !== null ||
    perRecipient !== null;
  return widened
    ? { kind: "widened", addedAgents, addedChannels, total, perRecipient }
    : null;
}

/**
 * The channel boxes: every declared channel, then any granted one the plugin
 * no longer declares, so the administrator sees it and can take it away. The
 * kernel narrows its view to declared channels today; this keeps the editor
 * honest should it stop doing so.
 */
export function channelChoices(
  dm: DirectMessagesGrantView,
  draft: PolicyDraft,
): { type: string; declared: boolean }[] {
  const declared = dm.declared?.channels ?? [];
  // On record or still ticked: an unticked one stays in view until saved.
  const undeclared = [
    ...new Set([...(dm.granted?.channel_types ?? []), ...draft.channelTypes]),
  ].filter((type) => !declared.includes(type));
  return [
    ...declared.map((type) => ({ type, declared: true })),
    ...undeclared.map((type) => ({ type, declared: false })),
  ];
}

/** Why a granted policy reaches nobody yet; empty when it reaches someone. */
export function reachGaps(
  draft: PolicyDraft,
): ("no_channel" | "no_agent" | "no_recipient")[] {
  if (!draft.enabled) return [];
  return [
    ...(draft.channelTypes.length === 0 ? (["no_channel"] as const) : []),
    ...(draft.agents.length === 0 ? (["no_agent"] as const) : []),
    ...(draft.mode === "list" && draft.personIds.length === 0
      ? (["no_recipient"] as const)
      : []),
  ];
}

/** `toggled` for weekdays, kept in calendar order. */
export function toggledWeekday(
  days: readonly Weekday[],
  day: Weekday,
  on: boolean,
): Weekday[] {
  const rest = days.filter((entry) => entry !== day);
  return (on ? [...rest, day] : rest).sort((a, b) => a - b);
}
