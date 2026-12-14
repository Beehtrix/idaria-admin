import type { ExecutionOverviewDto } from "@/lib/core/agents";

import { stackNodeId } from "./canvas-fold";
import {
  agentNodeId,
  type CanvasEdgeSpec,
  channelNodeId,
} from "./canvas-model";

export type ActivityKind =
  "process" | "discussion" | "routine" | "turn" | "chat";

/** Something an agent is doing right now, as far as the instance tells. */
export type CanvasActivity = {
  id: string;
  kind: ActivityKind;
  agentSlug: string;
  /** Where it runs, when the instance knows. */
  channelType: string | null;
  channelKey: string | null;
  /** turn: the agent whose turn asked for this one (a consultation). */
  askedBy?: string | null;
  /** turn: plugins whose tools it has called so far. */
  pluginIds?: readonly string[];
  /** turn: what started it, when the instance says (a newer kernel). */
  origin?: TurnOriginKind | null;
};

export type TurnOriginKind =
  | "channel"
  | "web"
  | "consultation"
  | "routine"
  | "trigger"
  | "workflow"
  | "discussion";

const ORIGIN_KINDS: ReadonlySet<string> = new Set<TurnOriginKind>([
  "channel",
  "web",
  "consultation",
  "routine",
  "trigger",
  "workflow",
  "discussion",
]);

/** One turn as `GET /v1/admin/turns` lists it. */
export type LiveTurnDto = {
  id: string;
  agent_slug: string;
  channel_type: string | null;
  chat_id: string | null;
  asked_by: string | null;
  started_at: string;
  ended_at: string | null;
  tools: Array<{ name: string; plugin_id: string | null }>;
  tools_used: Array<{ name: string; plugin_id: string | null }>;
  /** What started the turn; absent on an older kernel. */
  origin?: { kind: string; ref: string | null } | null;
  /** Live id of the turn that asked for this one; absent on an older kernel. */
  asked_by_turn?: string | null;
};

function originKindOf(turn: LiveTurnDto): TurnOriginKind | null {
  const kind = turn.origin?.kind;
  return typeof kind === "string" && ORIGIN_KINDS.has(kind)
    ? (kind as TurnOriginKind)
    : null;
}

export type LiveTurnsDto = {
  running: LiveTurnDto[];
  recent: LiveTurnDto[];
  linger_ms: number;
  generated_at: string;
};

/**
 * How long a turn that has ended still counts as running here: a few polls,
 * so a short turn is seen and its lines do not flicker away at once.
 */
export const TURN_AFTERGLOW_MS = 4000;

/**
 * The turns agents work on now, and the ones that ended a moment ago
 * by the instance's own clock.
 */
export function turnActivitiesOf(
  turns: LiveTurnsDto | undefined,
): CanvasActivity[] {
  if (!turns) return [];
  const asOf = Date.parse(turns.generated_at);
  const justEnded = turns.recent.filter((turn) => {
    const ended = turn.ended_at === null ? NaN : Date.parse(turn.ended_at);
    return asOf - ended <= TURN_AFTERGLOW_MS;
  });
  return [...turns.running, ...justEnded].map((turn) => ({
    id: `turn:${turn.id}`,
    kind: "turn" as const,
    agentSlug: turn.agent_slug,
    channelType: turn.channel_type,
    channelKey: turn.chat_id,
    askedBy: turn.asked_by,
    origin: originKindOf(turn),
    pluginIds: [
      ...new Set(
        [...turn.tools, ...turn.tools_used].flatMap((tool) =>
          tool.plugin_id === null ? [] : [tool.plugin_id],
        ),
      ),
    ],
  }));
}

export type RunningRoutine = {
  id: string;
  agentSlug: string | null;
  channel: string | null;
};

/**
 * What runs now besides turns, read from the execution overview and the
 * routines.
 */
export function activitiesOf(
  execution: ExecutionOverviewDto | undefined,
  routines: readonly RunningRoutine[],
): CanvasActivity[] {
  const reservations = execution?.reservations ?? [];
  const processes = (execution?.scopes ?? [])
    .filter((scope) => !scope.stopped)
    .map((scope) => {
      const held = reservations.find(
        (entry) =>
          entry.process_id === scope.process_id &&
          entry.agent_slug === scope.agent_slug,
      );
      return {
        id: `process:${scope.id}`,
        kind: "process" as const,
        agentSlug: scope.agent_slug,
        channelType: held?.channel_type ?? null,
        channelKey: held?.chat_id ?? null,
      };
    });
  const discussions = (execution?.discussions ?? []).flatMap((run) =>
    run.participants.map((slug) => ({
      id: `discussion:${run.workflow_id}:${slug}`,
      kind: "discussion" as const,
      agentSlug: slug,
      channelType: run.chat?.channel_type ?? null,
      channelKey: run.chat?.chat_id ?? null,
    })),
  );
  const scheduled = routines.flatMap((routine) =>
    routine.agentSlug
      ? [
          {
            id: `routine:${routine.id}`,
            kind: "routine" as const,
            agentSlug: routine.agentSlug,
            channelType: routine.channel,
            channelKey: null,
          },
        ]
      : [],
  );
  return [...processes, ...discussions, ...scheduled];
}

/** Agents with at least one activity. */
export function busyAgentsOf(
  activities: readonly CanvasActivity[],
): Set<string> {
  return new Set(activities.map((activity) => activity.agentSlug));
}

/** The line from the channel a turn or process came through. */
function channelLine(
  edges: readonly CanvasEdgeSpec[],
  activity: CanvasActivity,
): CanvasEdgeSpec | undefined {
  if (activity.channelType === null) return undefined;
  const agent = agentNodeId(activity.agentSlug);
  const channel = channelNodeId(activity.channelType);
  const toAgent = edges.filter((edge) => edge.target === agent);
  return (
    toAgent.find(
      (edge) =>
        edge.data.kind === "binding" &&
        edge.source === channel &&
        edge.data.channelKey === activity.channelKey,
    ) ??
    toAgent.find(
      (edge) => edge.data.kind === "routing" && edge.source === channel,
    ) ??
    toAgent.find((edge) => edge.source === channel) ??
    toAgent.find(
      (edge) => edge.source === stackNodeId("channels", activity.agentSlug),
    )
  );
}

/**
 * The line from the trigger or routine card that started an activity: a
 * running routine, or a turn whose origin the instance names. Only the org
 * chart draws these lines.
 */
function entryLine(
  edges: readonly CanvasEdgeSpec[],
  activity: CanvasActivity,
): CanvasEdgeSpec | undefined {
  const kind =
    activity.kind === "routine"
      ? "routine"
      : activity.origin === "routine" || activity.origin === "trigger"
        ? activity.origin
        : null;
  if (kind === null) return undefined;
  return edges.find(
    (edge) =>
      edge.data.kind === "entry" &&
      edge.data.entryKind === kind &&
      edge.data.agentSlug === activity.agentSlug,
  );
}

/** The line that links an agent to a plugin, when one is among `edges`. */
function pluginLine(
  edges: readonly CanvasEdgeSpec[],
  agentSlug: string,
  pluginId: string,
): CanvasEdgeSpec | undefined {
  const fromAgent = edges.filter(
    (edge) => edge.source === agentNodeId(agentSlug),
  );
  return (
    fromAgent.find(
      (edge) => edge.data.kind === "grant" && edge.data.systemRef === pluginId,
    ) ??
    fromAgent.find(
      (edge) => edge.data.kind === "mcp" && edge.data.via?.includes(pluginId),
    )
  );
}

/** The line from an agent to a plugin whose tool its turn called. */
function systemLine(
  edges: readonly CanvasEdgeSpec[],
  agentSlug: string,
  pluginId: string,
): CanvasEdgeSpec | undefined {
  return (
    pluginLine(edges, agentSlug, pluginId) ??
    edges.find(
      (edge) =>
        edge.source === agentNodeId(agentSlug) &&
        edge.target === stackNodeId("systems", agentSlug),
    )
  );
}

/**
 * Lines of the full graph to draw although their stack is folded: the ones
 * to the systems whose tools something calls right now. The card comes out
 * of its stack for as long as that lasts and goes back in afterwards.
 */
export function revealedEdgeIds(
  edges: readonly CanvasEdgeSpec[],
  activities: readonly CanvasActivity[],
): Set<string> {
  const lines = activities.flatMap((activity) =>
    (activity.pluginIds ?? []).map((pluginId) =>
      pluginLine(edges, activity.agentSlug, pluginId),
    ),
  );
  return new Set(lines.flatMap((line) => (line ? [line.id] : [])));
}

/**
 * The drawn lines an activity travels. From the channel: the chat's
 * own line when it is drawn, else the channel's line to the agent, else the
 * folded stack. A consulted agent's turn travels the consultation's line
 * instead: the message reached the asking agent. A turn also travels to every
 * system whose tool it called.
 */
export function activeEdgeIds(
  edges: readonly CanvasEdgeSpec[],
  activities: readonly CanvasActivity[],
): Set<string> {
  const lines = activities.flatMap((activity) => {
    const inbound = activity.askedBy
      ? edges.find(
          (edge) =>
            // A lead asking its member travels the team's line.
            (edge.data.kind === "consultation" || edge.data.kind === "team") &&
            edge.data.agentSlug === activity.askedBy &&
            edge.data.toSlug === activity.agentSlug,
        )
      : (entryLine(edges, activity) ?? channelLine(edges, activity));
    const outbound = (activity.pluginIds ?? []).map((pluginId) =>
      systemLine(edges, activity.agentSlug, pluginId),
    );
    return [inbound, ...outbound];
  });
  return new Set(lines.flatMap((line) => (line ? [line.id] : [])));
}
