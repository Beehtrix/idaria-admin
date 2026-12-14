import {
  type BroadReachConfirmation,
  callJson,
  confirmationFields,
} from "@/lib/core/agents";

/** The personality block of the identity route: sliders 0–100 and free notes. */
export type WorkforcePersonality = {
  template?: string;
  axes?: Record<string, number>;
  custom_notes?: string;
};

export type WorkforcePlanAgent = {
  slug: string;
  name: string;
  role?: string;
  description?: string;
  instructions?: string;
  language?: string;
  area?: string;
  personality?: WorkforcePersonality;
  capabilities: string[];
  /** The agent template of a capability plugin this entry started from. */
  template?: { capability: string; id: string };
  /**
   * For an agent that exists: the identity fields the administrator confirmed to
   * overwrite. Absent means none.
   */
  confirmed_changes?: string[];
  /** The request asks to replace the personality's free note; its own proposal (`personality_notes`). */
  replace_personality_notes?: boolean;
  available_to_everyone: boolean;
};

export type WorkforceOpenPoint = {
  agent?: string;
  kind:
    | "capability_not_installed"
    | "capability_unavailable"
    | "unsupported"
    | "question";
  text: string;
};

/** A workforce plan as the kernel defines it (ADR-0385 in the core). */
export type WorkforcePlan = {
  version: 1;
  summary: string;
  agents: WorkforcePlanAgent[];
  teams: { lead: string; members: string[] }[];
  consultations: {
    from: string;
    to: string;
    /** What the consulted agent may pass on; only the administrator raises it. */
    disclosure: WorkforceDisclosure;
  }[];
  open_points: WorkforceOpenPoint[];
};

export const WORKFORCE_DISCLOSURES = [
  "none",
  "existence",
  "aggregate",
  "redacted",
  "full",
] as const;
export type WorkforceDisclosure = (typeof WORKFORCE_DISCLOSURES)[number];

export type WorkforceIssue = {
  severity: "error" | "warning";
  code: string;
  path: string;
  message: string;
};

export type WorkforceStepKind =
  | "agent.create"
  | "agent.identity"
  | "agent.area"
  | "agent.capability"
  | "consultation.switch"
  | "consultation.grant"
  | "team.member"
  | "agent.availability";

export type WorkforceStep = {
  id: string;
  kind: WorkforceStepKind;
  agent: string;
  subject?: string;
  /** `null`: this instance cannot run the step. */
  request: {
    method: "POST" | "PUT" | "PATCH";
    path: string;
    body: Record<string, unknown>;
  } | null;
  /** `system_not_installed`: the grant waits until the system is connected. */
  unavailable?: "team_relation" | "system_not_installed";
  /** An identity step of an existing agent: the fields it changes. */
  changes?: string[];
  /**
   * A preview: the kernel is expected to ask the administrator to confirm this
   * step, because it opens what a team member holds to everyone through a
   * lead everyone may use. The step never carries the confirmation itself;
   * the kernel's refusal names what is confirmed when the step runs.
   */
  confirmation?: {
    change: "team_member" | "lead_available_to_everyone" | "member_grant";
    leads: string[];
    exposed: { member: string; capabilities: string[] }[];
  };
};

/** What the preview says about a capability the plan names. */
export type WorkforceCapability = {
  id: string;
  name: string;
  kind: string;
  writes: boolean;
  unavailable: boolean;
  /**
   * How far the system is connected (`not_installed`, `config_required`,
   * `connection_failed`, `awaiting_llm`, `errored`, `ready`). Absent on a
   * kernel that does not tell.
   */
  state?: string;
  /**
   * The packages this one works through that are not ready. They are
   * connected on the instance, never granted to an agent for it.
   */
  requires?: { id: string; name: string; state: string }[];
  /** The plugin's agent templates, by name. */
  templates?: { id: string; name: string }[];
};

/** An identity value of an existing agent the plan would replace or fill. */
export type WorkforceProposal = {
  agent: string;
  field: string;
  before: unknown;
  after: unknown;
  /**
   * What confirms this change: the field and a digest of `after` as it
   * would be written. Absent on a kernel that confirms by field name.
   */
  token?: string;
  confirmed: boolean;
  /**
   * The field is empty today and the plan fills it without a tick
   * (`before` is null, ADR-0400 in the core). Shown, not confirmed.
   */
  fills_empty?: boolean;
};

export type WorkforcePlanResult = {
  plan: WorkforcePlan | null;
  issues: WorkforceIssue[];
  steps: WorkforceStep[];
  capabilities?: WorkforceCapability[];
  /** A team lets the lead ask its direct members with their own access (ADR-0387 in the core). */
  team_consultation?: boolean;
  /** An agent may be a member of several teams on this instance. */
  team_multiple_leads?: boolean;
  /** What the plan would overwrite or fill on agents that exist; absent on an older kernel. */
  proposals?: WorkforceProposal[];
};

/**
 * A model writes a plan from the prompt; `plan` is the draft a follow-up
 * changes. Aborting `signal` closes the request, and the kernel stops the
 * plan (idaria#2486).
 */
export function generateWorkforcePlan(
  prompt: string,
  plan?: WorkforcePlan,
  signal?: AbortSignal,
): Promise<WorkforcePlanResult> {
  return callJson<WorkforcePlanResult>("/v1/admin/workforce/plan", {
    method: "POST",
    body: JSON.stringify({ prompt, ...(plan ? { plan } : {}) }),
    ...(signal ? { signal } : {}),
  });
}

/** Check a plan against the instance and list the steps still missing. No model. */
export function compileWorkforcePlan(
  plan: WorkforcePlan,
): Promise<WorkforcePlanResult> {
  return callJson<WorkforcePlanResult>("/v1/admin/workforce/plan/compile", {
    method: "POST",
    body: JSON.stringify({ plan }),
  });
}

/** Steps name kernel paths (`/api/v1/…`); `callJson` adds the `/api` itself. */
export function stepPath(path: string): string {
  return path.startsWith("/api/") ? path.slice("/api".length) : path;
}

/**
 * Make the call of one step. `confirmBroadReach` repeats a step the kernel
 * refused until the administrator confirmed it (`useBroadReachConfirm`): a grant,
 * a team membership or an availability.
 */
export function runWorkforceStep(
  step: WorkforceStep,
  confirmBroadReach: BroadReachConfirmation = false,
): Promise<unknown> {
  if (!step.request) return Promise.reject(new Error("step_unavailable"));
  const body = {
    ...step.request.body,
    ...confirmationFields(confirmBroadReach),
  };
  return callJson<unknown>(stepPath(step.request.path), {
    method: step.request.method,
    body: JSON.stringify(body),
  });
}
