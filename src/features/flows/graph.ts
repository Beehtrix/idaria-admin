import type { ConductorTemplateSlotMapping } from "@/lib/core/api";

import { safeJson } from "./api";
import {
  EMPTY_WORKFLOW_TRIGGER,
  hydrateWorkflowTrigger,
  serializeWorkflowTrigger,
  WORKFLOW_ONLY_FIELDS,
  type WorkflowTriggerDraft,
} from "./workflow-trigger";

export type StepKind = "agent" | "action" | "human" | "timer";
export type TriggerKind = "manual" | "event" | "cron" | "webhook" | "workflow";

export type HumanDraft = {
  principalKind: "user" | "group";
  principalRef: string;
  channel: string;
  message: string;
  reminderInterval: string;
  deadline: string;
  quorum: "any" | "all";
  strictApproval: boolean;
  /** `human` keys the step editor does not offer (`notifyOnOpen` …), kept on save. */
  extra: Record<string, unknown>;
};

export type StepDraft = {
  stepId: string;
  kind: StepKind;
  agentId: string;
  prompt: string;
  actionId: string;
  /** JSON text. */
  input: string;
  human: HumanDraft;
  /** JSON text. */
  postcondition: string;
  fallbackTransitionId: string;
  isEntry: boolean;
  /** Backend-only fields (`say`, `timer`, `responseSchema`) survive a save. */
  raw: Record<string, unknown>;
};

export type EdgeDraft = {
  id: string;
  source: string;
  target: string;
  /** JSON text. */
  guard: string;
  /** Transition fields the designer does not edit (ADR 0417 `label` …), kept on save. */
  extra?: Record<string, unknown>;
};

export type PositionedStep = {
  id: string;
  position: { x: number; y: number };
  data: StepDraft;
};

export type TriggerDraft = {
  kind: TriggerKind;
  eventId: string;
  cron: string;
  /**
   * IANA zone the cron expression is read in (Core ADR 0250). Null: not named,
   * the kernel keeps the zone stored with the expression (UTC for a new one).
   */
  timezone: string | null;
  /** ADR 0435 — the fields of a `workflow` trigger. */
  workflow: WorkflowTriggerDraft;
  /** A trigger the designer does not edit (webhook, filter …) stays as it is. */
  raw: Record<string, unknown> | null;
  foreignKind: string | null;
};

export type HydratedGraph = {
  steps: PositionedStep[];
  edges: EdgeDraft[];
  trigger: TriggerDraft;
  nextId: number;
  /** Graph fields the designer does not edit (ADR 0417 `phases` …) survive a save. */
  extra: Record<string, unknown>;
};

export const CHANNELS = ["teams", "telegram", "discord", "whatsapp"];

export const EMPTY_GRAPH = {
  entryStepId: "",
  steps: [],
  transitions: [],
  triggers: [],
};

export const EMPTY_TRIGGER: TriggerDraft = {
  kind: "manual",
  eventId: "",
  cron: "",
  timezone: null,
  workflow: EMPTY_WORKFLOW_TRIGGER,
  raw: null,
  foreignKind: null,
};

export function emptyStep(kind: StepKind, n: number): StepDraft {
  return {
    stepId: `${kind}-${n}`,
    kind,
    agentId: kind === "agent" ? "fallback" : "",
    prompt: kind === "agent" ? "Do your task." : "",
    actionId: "",
    input: "",
    human: {
      principalKind: "group",
      principalRef: "",
      channel: "teams",
      message: "",
      reminderInterval: "",
      deadline: "",
      quorum: "any",
      strictApproval: false,
      extra: {},
    },
    postcondition: "",
    fallbackTransitionId: "",
    isEntry: false,
    raw: {},
  };
}

export function gridPosition(index: number): { x: number; y: number } {
  return {
    x: 20 + (index % 2) * 240,
    y: 146 + Math.floor(index / 2) * 130,
  };
}

const text = (value: unknown): string =>
  value === undefined || value === null ? "" : String(value);

function hydrateStep(
  step: Record<string, unknown>,
  index: number,
  entry: unknown,
): PositionedStep {
  const kind = step["kind"] as StepKind;
  const human = (step["human"] ?? {}) as Record<string, unknown>;
  const principal = (human["principal"] ?? {}) as Record<string, unknown>;
  const {
    principal: _principal,
    channel: _channel,
    message: _message,
    reminderInterval: _reminder,
    deadline: _deadline,
    quorum: _quorum,
    strictApproval: _strict,
    responseSchema: _schema,
    ...humanExtra
  } = human;
  const authored = step["position"] as { x?: unknown; y?: unknown } | undefined;
  const hasPosition =
    typeof authored?.x === "number" && typeof authored.y === "number";
  const {
    id: _id,
    kind: _kind,
    agentId: _agent,
    prompt: _prompt,
    actionId: _action,
    input: _input,
    human: _human,
    postcondition: _post,
    fallbackTransitionId: _fallback,
    position: _position,
    ...raw
  } = step;
  return {
    id: String(step["id"]),
    position: hasPosition
      ? { x: authored.x as number, y: authored.y as number }
      : gridPosition(index),
    data: {
      ...emptyStep(kind, index + 1),
      stepId: String(step["id"]),
      kind,
      agentId: text(step["agentId"]),
      prompt: text(step["prompt"]),
      actionId: text(step["actionId"]),
      input:
        step["input"] === undefined
          ? ""
          : JSON.stringify(step["input"], null, 2),
      human: {
        principalKind: principal["kind"] === "user" ? "user" : "group",
        principalRef: text(principal["ref"]),
        channel: text(human["channel"]) || "teams",
        message: text(human["message"]),
        reminderInterval: text(human["reminderInterval"]),
        deadline: text(human["deadline"]),
        quorum: human["quorum"] === "all" ? "all" : "any",
        strictApproval: human["strictApproval"] === true,
        extra: humanExtra,
      },
      postcondition:
        step["postcondition"] === undefined
          ? ""
          : JSON.stringify(step["postcondition"], null, 2),
      fallbackTransitionId: text(step["fallbackTransitionId"]),
      isEntry: step["id"] === entry,
      raw:
        typeof human["responseSchema"] === "object"
          ? { ...raw, responseSchema: human["responseSchema"] }
          : raw,
    },
  };
}

function hydrateTrigger(triggers: unknown): TriggerDraft {
  const [first] = Array.isArray(triggers)
    ? (triggers as Record<string, unknown>[])
    : [];
  if (!first) return EMPTY_TRIGGER;
  const kind = first["kind"];
  const known =
    kind === "manual" ||
    kind === "event" ||
    kind === "cron" ||
    kind === "webhook" ||
    kind === "workflow";
  return {
    kind: known ? kind : "manual",
    eventId: text(first["eventId"]),
    cron: text(first["cron"]),
    timezone:
      typeof first["timezone"] === "string" && first["timezone"].trim()
        ? first["timezone"].trim()
        : null,
    workflow: hydrateWorkflowTrigger(first),
    raw: first,
    foreignKind: known ? null : text(kind),
  };
}

/** Largest number used in `<word>-<n>` ids, so new ids never collide. */
function highestId(ids: readonly string[]): number {
  return ids.reduce((max, id) => {
    const match = /-(\d+)$/.exec(id);
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
}

export function hydrateGraph(graph: unknown): HydratedGraph | null {
  const shape = graph as {
    entryStepId?: unknown;
    steps?: unknown;
    transitions?: unknown;
    triggers?: unknown;
    [field: string]: unknown;
  } | null;
  if (!shape || !Array.isArray(shape.steps)) return null;
  const {
    entryStepId: _entry,
    steps: _steps,
    transitions: _transitions,
    triggers: _triggers,
    ...extra
  } = shape;
  const transitions = Array.isArray(shape.transitions)
    ? (shape.transitions as Record<string, unknown>[])
    : [];
  const steps = (shape.steps as Record<string, unknown>[]).map((step, index) =>
    hydrateStep(step, index, shape.entryStepId),
  );
  const edges = transitions.map(
    ({ id, source, target, guard, ...rest }): EdgeDraft => ({
      id: String(id),
      source: String(source),
      target: String(target),
      guard: guard === undefined ? "" : JSON.stringify(guard),
      ...(Object.keys(rest).length > 0 ? { extra: rest } : {}),
    }),
  );
  return {
    steps,
    edges,
    trigger: hydrateTrigger(shape.triggers),
    extra,
    nextId: highestId([
      ...steps.map((step) => step.data.stepId),
      ...edges.map((edge) => edge.id),
    ]),
  };
}

function jsonField(value: string, field: string): unknown {
  const parsed = safeJson(value);
  if (parsed === undefined) throw new GraphFieldError(field);
  return parsed;
}

/** A JSON field in the inspector does not parse. Names the step. */
export class GraphFieldError extends Error {
  constructor(public readonly field: string) {
    super(field);
    this.name = "GraphFieldError";
  }
}

function serializeStep(node: PositionedStep): Record<string, unknown> {
  const { data } = node;
  const { responseSchema, ...raw } = data.raw;
  const step: Record<string, unknown> = {
    ...raw,
    id: data.stepId,
    kind: data.kind,
    position: node.position,
  };
  if (data.kind === "agent") {
    step["agentId"] = data.agentId;
    if (data.prompt.trim()) step["prompt"] = data.prompt;
  }
  if (data.kind === "action") {
    step["actionId"] = data.actionId;
    if (data.input.trim()) {
      step["input"] = jsonField(data.input, data.stepId);
    }
  }
  if (data.kind === "human") {
    const { human } = data;
    step["human"] = {
      ...human.extra,
      principal: { kind: human.principalKind, ref: human.principalRef },
      channel: human.channel,
      message: human.message,
      ...(human.reminderInterval.trim()
        ? { reminderInterval: human.reminderInterval }
        : {}),
      ...(human.deadline.trim() ? { deadline: human.deadline } : {}),
      quorum: human.quorum,
      ...(human.strictApproval ? { strictApproval: true } : {}),
      ...(responseSchema ? { responseSchema } : {}),
    };
  }
  if (data.postcondition.trim()) {
    step["postcondition"] = jsonField(data.postcondition, data.stepId);
  }
  if (data.fallbackTransitionId.trim()) {
    step["fallbackTransitionId"] = data.fallbackTransitionId;
  }
  return step;
}

function serializeTrigger(trigger: TriggerDraft): Record<string, unknown> {
  if (trigger.foreignKind) return trigger.raw ?? { id: "tr", kind: "manual" };
  const base: Record<string, unknown> = {
    ...(trigger.raw ?? {}),
    id: "tr",
    kind: trigger.kind,
  };
  delete base["eventId"];
  delete base["cron"];
  delete base["timezone"];
  for (const field of WORKFLOW_ONLY_FIELDS) delete base[field];
  // A workflow trigger's predicate reads the ending run; it never becomes an
  // event filter when the kind changes.
  const workflowBefore = trigger.raw?.["kind"] === "workflow";
  if (
    (trigger.kind !== "event" && trigger.kind !== "webhook") ||
    workflowBefore
  ) {
    delete base["filter"];
  }
  if (trigger.kind === "workflow") {
    Object.assign(
      base,
      serializeWorkflowTrigger(trigger.workflow, (value) =>
        jsonField(value, "filter"),
      ),
    );
  }
  if (
    (trigger.kind === "event" || trigger.kind === "webhook") &&
    trigger.eventId.trim()
  ) {
    base["eventId"] = trigger.eventId.trim();
  }
  if (trigger.kind === "cron" && trigger.cron.trim()) {
    base["cron"] = trigger.cron.trim();
    if (trigger.timezone) base["timezone"] = trigger.timezone;
  }
  return base;
}

/** Throws {@link GraphFieldError} when a JSON field does not parse. */
export function serializeGraph(
  steps: readonly PositionedStep[],
  edges: readonly EdgeDraft[],
  trigger: TriggerDraft,
  extra: Record<string, unknown> = {},
): unknown {
  const byNode = new Map(steps.map((step) => [step.id, step.data.stepId]));
  const transitions = edges.map((edge) => {
    const transition: Record<string, unknown> = {
      ...edge.extra,
      id: edge.id,
      source: byNode.get(edge.source) ?? edge.source,
      target: byNode.get(edge.target) ?? edge.target,
    };
    if (edge.guard.trim()) {
      transition["guard"] = jsonField(edge.guard, edge.id);
    }
    return transition;
  });
  const entry = steps.find((step) => step.data.isEntry) ?? steps[0];
  return {
    ...extra,
    entryStepId: entry?.data.stepId ?? "",
    steps: steps.map(serializeStep),
    transitions,
    triggers: [serializeTrigger(trigger)],
  };
}

const COMBINING_MARKS = /[̀-ͯ]/g;

/** Name to slug: ASCII, a-z0-9, dashes. Folds umlauts and accents. */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** While typing: keeps a trailing dash so `my-flow` can be typed left to right. */
export function slugifyLive(value: string): string {
  return value
    .normalize("NFKD")
    .replace(COMBINING_MARKS, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+/, "");
}

export function describeActionId(actionId: string): {
  label: string;
  isMcp: boolean;
  /** The MCP server id of an `mcp:<server>:<tool>` action. */
  server?: string;
} {
  if (!actionId.startsWith("mcp:")) return { label: actionId, isMcp: false };
  const rest = actionId.slice("mcp:".length);
  const separator = rest.indexOf(":");
  const tool = separator >= 0 ? rest.slice(separator + 1) : rest;
  const server = separator > 0 ? rest.slice(0, separator) : undefined;
  return {
    label: tool || actionId,
    isMcp: true,
    ...(server ? { server } : {}),
  };
}

const HANDOFF_KEY = "idaria.flows.designer-handoff";

export type DesignerHandoff = {
  graph: unknown;
  slug?: string;
  name?: string;
  enable?: boolean;
};

/** Template and chat hand a graph to the designer across the navigation. */
export function storeHandoff(handoff: DesignerHandoff): void {
  window.sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(handoff));
}

export function takeHandoff(): DesignerHandoff | null {
  const stored = window.sessionStorage.getItem(HANDOFF_KEY);
  if (!stored) return null;
  window.sessionStorage.removeItem(HANDOFF_KEY);
  return (safeJson(stored) as DesignerHandoff | undefined) ?? null;
}

const PROPOSAL_KEY = "idaria.flows.template-proposal";

export type TemplateProposalHandoff = {
  templateId: string;
  version: number;
  prefill: ConductorTemplateSlotMapping;
};

export function storeProposal(proposal: TemplateProposalHandoff): void {
  window.sessionStorage.setItem(PROPOSAL_KEY, JSON.stringify(proposal));
}

export function takeProposal(): TemplateProposalHandoff | null {
  const stored = window.sessionStorage.getItem(PROPOSAL_KEY);
  if (!stored) return null;
  window.sessionStorage.removeItem(PROPOSAL_KEY);
  return (safeJson(stored) as TemplateProposalHandoff | undefined) ?? null;
}
