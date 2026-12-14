import {
  type AdminAgentDto,
  isModeratorAgent,
  type PluginCatalogEntryDto,
} from "@/lib/core/agents";
import { channelTypesOfCatalog } from "@/lib/core/channel-types";
import type { AdminChannelDto, ChannelsListDto } from "@/lib/core/channels";
import type { ConsultationGrantDto } from "@/lib/core/consultation";
import type { PluginKind } from "@/lib/core/store-types";

import { isQuietChat, isStaleBinding } from "../channels/chat-state";
import { holdsBaseModulesOnly } from "../shared/agent-reach-lines";

/** Chats a channel shows before „alle zeigen“. */
export const CHAT_LIMIT = 6;

/** Handles of an agent card. */
export const AGENT_IN = "in";
export const AGENT_OUT = "out";
export const CONSULT_IN = "consult-in";
export const CONSULT_OUT = "consult-out";
/** Handle of a channel's head: the edges nobody draws start here. */
export const CHANNEL_HEAD = "head";

const CAPABILITY_KINDS: readonly PluginKind[] = [
  "integration",
  "tool",
  "skill",
];

export type McpServerInfo = {
  id: string;
  name: string;
  status: string;
  /** Where a remote server is reached; `null` for a local one. */
  endpoint?: string | null;
};

export type CanvasSources = {
  agents: readonly AdminAgentDto[];
  defaultAgentId: string | null;
  /** `undefined` = the source failed; the canvas shows what the rest knows. */
  channels: ChannelsListDto | undefined;
  catalog: readonly PluginCatalogEntryDto[] | undefined;
  mcpServers: readonly McpServerInfo[] | undefined;
  consultations: readonly ConsultationGrantDto[];
};

export type ChatRow = {
  key: string;
  label: string;
  /** Slug of the agent the chat is bound to, also a vanished one. */
  boundSlug: string | null;
  /** The binding names an agent that can no longer answer. */
  unavailable: boolean;
  /** Nothing serves the channel type any more. */
  stale: boolean;
  /** The channel runs and has had no message in this chat yet. */
  quiet: boolean;
};

export type ChannelData = {
  channelType: string;
  pluginId: string | null;
  chats: ChatRow[];
};

/**
 * Who may use an agent and in which channels (its availability), as a card
 * shows it. `who: null` = the middleware does not report availability.
 */
export type AgentAccess = {
  who: "everyone" | "named" | "nobody" | null;
  /** People and roles named besides „everyone“. */
  named: number;
  /** Channel types it answers in; `null` = every channel. */
  channels: string[] | null;
};

export type AgentData = {
  slug: string;
  name: string;
  enabled: boolean;
  moderator: boolean;
  isDefault: boolean;
  model: string | null;
  systems: number | null;
  broad: boolean;
  /** What the agent is there for, in the registry's words. */
  description: string | null;
  /** The area the agent is filed under in the org chart; ordering only. */
  area: string | null;
  access: AgentAccess;
};

export type SystemData = {
  type: "plugin" | "mcp_server";
  ref: string;
  name: string;
  /** Manifest kind of a plugin; `null` for an MCP server. */
  pluginKind: PluginKind | null;
  version: string | null;
  hosts: string[];
  /** No package store holds the plugin: it runs nowhere. */
  missing: boolean;
  /** An MCP server that is switched off. */
  disabled: boolean;
  agents: number;
};

export type CanvasEdgeKind =
  | "binding"
  | "routing"
  | "grant"
  | "mcp"
  | "consultation"
  /** View only: an agent's folded cards, and what a system reaches outside. */
  | "stack"
  | "external"
  /** Org chart only: a channel the agent may answer in (its availability). */
  | "access"
  /** Org chart only: triggers or routines that start the agent. */
  | "entry"
  /** Org chart only: a lead and a member of its team. Orders, never instructs. */
  | "team";

export type CanvasEdgeData = {
  kind: CanvasEdgeKind;
  /** Slug of the agent at the agent end (the asking agent of a consultation). */
  agentSlug: string;
  /** binding and routing: the channel type. */
  channelType?: string;
  /** binding: the chat. */
  channelKey?: string;
  /** routing: the instance default answers here. */
  isDefault?: boolean;
  /** routing: the agent has its own identity on the channel. */
  ownBot?: boolean;
  /** grant and mcp: plugin id or MCP server id. */
  systemRef?: string;
  /** grant: `false` = the row exists, switched off. */
  enabled?: boolean;
  /**
   * grant: #2423, ADR-0366 — the row is stored on the instance default, which
   * holds the base modules only: it is not in effect.
   */
  inactive?: boolean;
  /** mcp: plugin ids through which the agent reaches the server. */
  via?: string[];
  read?: boolean;
  write?: boolean;
  /** consultation: slug of the asked agent; team: slug of the member. */
  toSlug?: string;
  /**
   * consultation: channel types the asked agent has its own bot on. Besides
   * the web chat the line takes effect only there (ADR 0379); absent on an
   * older middleware.
   */
  ownChannels?: readonly string[];
  /** stack: the column the folded cards stand in. */
  stackSide?: "channels" | "systems";
  /** entry: what starts the agent. */
  entryKind?: "trigger" | "routine";
  /**
   * consultation, org chart only: a member asks its lead, so the line runs
   * beside the tree's. The other direction is the team's line itself.
   */
  alongTeam?: "up";
  /**
   * team, org chart only: a further lead of a member that stands under
   * another one. Same kind of line, routed around the cards.
   */
  extraLead?: boolean;
  /** View only: taken back while another agent is in focus. */
  muted?: boolean;
};

export type CanvasNodeSpec =
  | { id: string; type: "channel"; data: ChannelData }
  | { id: string; type: "agent"; data: AgentData }
  | { id: string; type: "system"; data: SystemData };

export type CanvasEdgeSpec = {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
  data: CanvasEdgeData;
};

export type CanvasGraph = {
  nodes: CanvasNodeSpec[];
  edges: CanvasEdgeSpec[];
};

export const channelNodeId = (type: string) => `channel:${type}`;
export const agentNodeId = (slug: string) => `agent:${slug}`;
export const pluginNodeId = (id: string) => `plugin:${id}`;
export const mcpNodeId = (id: string) => `mcp:${id}`;
export const chatHandle = (key: string) => `chat:${key}`;

function compare(a: string, b: string): number {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/** The host of an http(s) endpoint; a placeholder or a command has none. */
function hostsOfEndpoint(endpoint: string | null | undefined): string[] {
  if (!endpoint || endpoint.includes("{")) return [];
  try {
    const url = new URL(endpoint);
    return url.protocol === "http:" || url.protocol === "https:"
      ? [url.host]
      : [];
  } catch {
    return [];
  }
}

function isCapability(entry: PluginCatalogEntryDto): boolean {
  return entry.capability ?? CAPABILITY_KINDS.includes(entry.kind);
}

function chatRow(
  channel: AdminChannelDto,
  list: ChannelsListDto | undefined,
): ChatRow {
  return {
    key: channel.channel_key,
    label: channel.label || channel.channel_key,
    boundSlug: channel.bound_agent_slug,
    unavailable:
      channel.bound_agent_status === "disabled" ||
      channel.bound_agent_status === "deleted",
    stale: isStaleBinding(channel, list),
    quiet: isQuietChat(channel, list),
  };
}

function channelNodes(sources: CanvasSources): CanvasNodeSpec[] {
  const listed = sources.channels?.channels ?? [];
  const types = new Set<string>([
    ...channelTypesOfCatalog(sources.catalog),
    ...(sources.channels?.directory_types ?? []),
    ...listed.map((channel) => channel.channel_type),
    ...sources.agents.flatMap((agent) => agent.own_bot_channels ?? []),
  ]);
  return [...types].sort(compare).map((channelType) => {
    const rows = listed.filter((c) => c.channel_type === channelType);
    const plugin = (sources.catalog ?? []).find(
      (entry) =>
        entry.kind === "channel" &&
        (entry.channel_types ?? []).includes(channelType),
    );
    return {
      id: channelNodeId(channelType),
      type: "channel" as const,
      data: {
        channelType,
        pluginId: plugin?.id ?? rows[0]?.origin_plugin_id ?? null,
        // Bound chats first: they carry the edges.
        chats: rows
          .map((channel) => chatRow(channel, sources.channels))
          .sort(
            (a, b) =>
              Number(b.boundSlug !== null) - Number(a.boundSlug !== null) ||
              compare(a.label, b.label),
          ),
      },
    };
  });
}

/**
 * The area an agent is filed under. Read defensively: a middleware that
 * predates areas does not send the field.
 */
export function areaOf(agent: AdminAgentDto): string | null {
  const raw = (agent as { area?: unknown }).area;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : null;
}

export function accessOf(agent: AdminAgentDto): AgentAccess {
  const availability = agent.availability;
  if (!availability) return { who: null, named: 0, channels: null };
  const named = availability.principals.length;
  const nobodyInChannels =
    availability.channels !== null && availability.channels.length === 0;
  return {
    who:
      nobodyInChannels || (!availability.everyone && named === 0)
        ? "nobody"
        : availability.everyone
          ? "everyone"
          : "named",
    named,
    channels:
      availability.channels === null ? null : [...availability.channels],
  };
}

function agentNodes(sources: CanvasSources): CanvasNodeSpec[] {
  return sources.agents.map((agent) => ({
    id: agentNodeId(agent.slug),
    type: "agent" as const,
    data: {
      slug: agent.slug,
      name: agent.name,
      enabled: agent.status === "enabled",
      moderator: isModeratorAgent(agent),
      isDefault: agent.id === sources.defaultAgentId,
      model: agent.effective_model ?? null,
      description: agent.description?.trim() || null,
      systems: agent.reach ? agent.reach.systems.length : null,
      broad: agent.reach?.broad ?? false,
      area: areaOf(agent),
      access: accessOf(agent),
    },
  }));
}

function systemNodes(sources: CanvasSources): CanvasNodeSpec[] {
  const agents = sources.agents;
  const holders = (ref: string, type: SystemData["type"]) =>
    holdersOf(agents, ref, type).length;

  const plugins = new Map<string, SystemData>();
  for (const entry of sources.catalog ?? []) {
    if (!isCapability(entry)) continue;
    plugins.set(entry.id, {
      type: "plugin",
      ref: entry.id,
      name: entry.name,
      pluginKind: entry.kind,
      version: entry.version,
      hosts: entry.network_outbound,
      missing: false,
      disabled: false,
      agents: holders(entry.id, "plugin"),
    });
  }
  // A row of a plugin the catalog no longer lists stays visible.
  for (const agent of agents) {
    for (const row of agent.plugins) {
      if (plugins.has(row.id)) continue;
      if (sources.catalog?.some((entry) => entry.id === row.id)) continue;
      plugins.set(row.id, {
        type: "plugin",
        ref: row.id,
        name: row.id,
        pluginKind: null,
        version: null,
        hosts: [],
        missing: true,
        disabled: false,
        agents: holders(row.id, "plugin"),
      });
    }
  }

  const servers = new Map<string, SystemData>();
  const server = (
    ref: string,
    name: string,
    disabled: boolean,
    endpoint?: string | null,
  ) =>
    servers.set(ref, {
      type: "mcp_server",
      ref,
      name,
      pluginKind: null,
      version: null,
      hosts: hostsOfEndpoint(endpoint),
      missing: false,
      disabled,
      agents: holders(ref, "mcp_server"),
    });
  for (const item of sources.mcpServers ?? []) {
    server(item.id, item.name, item.status !== "enabled", item.endpoint);
  }
  for (const agent of agents) {
    for (const system of agent.reach?.systems ?? []) {
      if (system.type !== "mcp_server" || servers.has(system.ref)) continue;
      server(system.ref, system.name, false);
    }
  }

  const byName = (a: SystemData, b: SystemData) =>
    compare(a.name.toLowerCase(), b.name.toLowerCase()) ||
    compare(a.ref, b.ref);
  return [
    ...[...plugins.values()].sort(byName).map((data) => ({
      id: pluginNodeId(data.ref),
      type: "system" as const,
      data,
    })),
    ...[...servers.values()].sort(byName).map((data) => ({
      id: mcpNodeId(data.ref),
      type: "system" as const,
      data,
    })),
  ];
}

function channelEdges(
  sources: CanvasSources,
  channels: readonly CanvasNodeSpec[],
): CanvasEdgeSpec[] {
  const slugs = new Set(sources.agents.map((agent) => agent.slug));
  const defaultAgent = sources.agents.find(
    (agent) => agent.id === sources.defaultAgentId,
  );
  return channels.flatMap((node) => {
    if (node.type !== "channel") return [];
    const { channelType, chats } = node.data;
    const bindings = chats
      .filter((row) => row.boundSlug !== null && slugs.has(row.boundSlug))
      .map((row) => ({
        id: `binding:${channelType}:${row.key}`,
        source: node.id,
        sourceHandle: chatHandle(row.key),
        target: agentNodeId(row.boundSlug as string),
        targetHandle: AGENT_IN,
        data: {
          kind: "binding" as const,
          agentSlug: row.boundSlug as string,
          channelType,
          channelKey: row.key,
        },
      }));
    // Who answers without a binding: an agent's own identity, and the default.
    const routed = sources.agents.filter(
      (agent) =>
        agent === defaultAgent ||
        (agent.own_bot_channels ?? []).includes(channelType),
    );
    const routing = routed.map((agent) => ({
      id: `routing:${channelType}:${agent.slug}`,
      source: node.id,
      sourceHandle: CHANNEL_HEAD,
      target: agentNodeId(agent.slug),
      targetHandle: AGENT_IN,
      data: {
        kind: "routing" as const,
        agentSlug: agent.slug,
        channelType,
        isDefault: agent === defaultAgent,
        ownBot: (agent.own_bot_channels ?? []).includes(channelType),
      },
    }));
    return [...bindings, ...routing];
  });
}

/**
 * #2423 — the agent is the instance default and holds the base modules only
 * (ADR-0366). Known from the reach; an older middleware does not say so.
 */
export function isBaseOnly(agent: CanvasSources["agents"][number]): boolean {
  return holdsBaseModulesOnly(agent);
}

/**
 * The agents that hold a system: an enabled plugin row, or an MCP server in
 * the reach. The instance default's stored rows do not count (ADR-0366).
 */
export function holdersOf<A extends CanvasSources["agents"][number]>(
  agents: readonly A[],
  ref: string,
  type: SystemData["type"],
): A[] {
  return agents.filter((agent) =>
    type === "plugin"
      ? !isBaseOnly(agent) &&
        agent.plugins.some((p) => p.id === ref && p.enabled)
      : (agent.reach?.systems ?? []).some(
          (s) => s.type === "mcp_server" && s.ref === ref,
        ),
  );
}

/** #2423 — a kernel capability grant (`kernel:<capability>`): reach, not a system. */
export function isKernelCapabilityRef(ref: string): boolean {
  return ref.startsWith("kernel:");
}

/** What the inspector says about a grant line, decided apart from rendering. */
export function grantState(
  data: Pick<CanvasEdgeData, "enabled" | "inactive">,
): {
  status: "enabled" | "off" | "inactive";
  showAccess: boolean;
} {
  if (data.enabled === false) return { status: "off", showAccess: false };
  if (data.inactive === true) return { status: "inactive", showAccess: false };
  return { status: "enabled", showAccess: true };
}

function systemEdges(
  sources: CanvasSources,
  systems: readonly CanvasNodeSpec[],
): CanvasEdgeSpec[] {
  const known = new Set(systems.map((node) => node.id));
  return sources.agents.flatMap((agent) => {
    const grants = agent.plugins
      .filter((row) => known.has(pluginNodeId(row.id)))
      .map((row) => {
        const reach = agent.reach?.systems.find(
          (s) => s.type === "plugin" && s.ref === row.id,
        );
        return {
          id: `grant:${agent.slug}:${row.id}`,
          source: agentNodeId(agent.slug),
          sourceHandle: AGENT_OUT,
          target: pluginNodeId(row.id),
          targetHandle: AGENT_IN,
          data: {
            kind: "grant" as const,
            agentSlug: agent.slug,
            systemRef: row.id,
            enabled: row.enabled,
            ...(isBaseOnly(agent) && row.enabled ? { inactive: true } : {}),
            read: reach?.read,
            write: reach?.write,
          },
        };
      });
    const servers = (agent.reach?.systems ?? [])
      .filter((s) => s.type === "mcp_server" && known.has(mcpNodeId(s.ref)))
      .map((s) => ({
        id: `mcp:${agent.slug}:${s.ref}`,
        source: agentNodeId(agent.slug),
        sourceHandle: AGENT_OUT,
        target: mcpNodeId(s.ref),
        targetHandle: AGENT_IN,
        data: {
          kind: "mcp" as const,
          agentSlug: agent.slug,
          systemRef: s.ref,
          via: s.via.filter((entry) => entry !== "grant"),
          read: s.read,
          write: s.write,
        },
      }));
    return [...grants, ...servers];
  });
}

function consultationEdges(sources: CanvasSources): CanvasEdgeSpec[] {
  const agents = new Map(sources.agents.map((agent) => [agent.slug, agent]));
  return sources.consultations
    .filter((grant) => agents.has(grant.from) && agents.has(grant.to))
    .map((grant) => ({
      id: `consultation:${grant.from}:${grant.to}`,
      source: agentNodeId(grant.from),
      sourceHandle: CONSULT_OUT,
      target: agentNodeId(grant.to),
      targetHandle: CONSULT_IN,
      data: {
        kind: "consultation" as const,
        agentSlug: grant.from,
        toSlug: grant.to,
        ownChannels: agents.get(grant.to)?.own_bot_channels,
      },
    }));
}

/** The canvas as the instance holds it: three columns and what links them. */
export function buildCanvasGraph(sources: CanvasSources): CanvasGraph {
  const channels = channelNodes(sources);
  const systems = systemNodes(sources);
  return {
    nodes: [...channels, ...agentNodes(sources), ...systems],
    edges: [
      ...channelEdges(sources, channels),
      ...systemEdges(sources, systems),
      ...consultationEdges(sources),
    ],
  };
}

/** Chats a channel card lists: all, or the first ones and every bound one. */
export function visibleChats(
  rows: readonly ChatRow[],
  expanded: boolean,
): ChatRow[] {
  if (expanded || rows.length <= CHAT_LIMIT) return [...rows];
  const bound = rows.filter((row) => row.boundSlug !== null);
  const open = rows.filter((row) => row.boundSlug === null);
  return [...bound, ...open.slice(0, Math.max(CHAT_LIMIT - bound.length, 0))];
}

export type ConnectionIntent =
  | { kind: "bind"; channelType: string; channelKey: string; agentSlug: string }
  /** From a channel itself, not one chat: the dialog asks what is meant. */
  | { kind: "channel"; channelType: string; agentSlug: string }
  | { kind: "grant"; agentSlug: string; pluginId: string }
  | { kind: "consult"; from: string; to: string };

export type ConnectionRefusal =
  | "moderator_binding"
  | "moderator_grant"
  | "moderator_consultation"
  | "mcp_grant"
  | "plugin_missing"
  | "self"
  | "agent_disabled"
  | "exists";

export type ConnectionVerdict =
  | { ok: true; intent: ConnectionIntent }
  | { ok: false; reason: ConnectionRefusal | null };

type Ends = {
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
};

const refuse = (reason: ConnectionRefusal | null): ConnectionVerdict => ({
  ok: false,
  reason,
});

/**
 * What a drawn line means, or why it cannot be drawn. `null` as the reason:
 * the two ends have nothing to do with each other.
 */
export function classifyConnection(
  graph: CanvasGraph,
  ends: Ends,
): ConnectionVerdict {
  const source = graph.nodes.find((node) => node.id === ends.source);
  const target = graph.nodes.find((node) => node.id === ends.target);
  if (!source || !target) return refuse(null);
  const linked = (
    kind: CanvasEdgeKind,
    match: (d: CanvasEdgeData) => boolean,
  ) => graph.edges.some((edge) => edge.data.kind === kind && match(edge.data));

  if (
    source.type === "channel" &&
    target.type === "agent" &&
    ends.sourceHandle === CHANNEL_HEAD
  ) {
    if (ends.targetHandle !== AGENT_IN) return refuse(null);
    return {
      ok: true,
      intent: {
        kind: "channel",
        channelType: source.data.channelType,
        agentSlug: target.data.slug,
      },
    };
  }

  if (source.type === "channel" && target.type === "agent") {
    const key = ends.sourceHandle?.startsWith("chat:")
      ? ends.sourceHandle.slice("chat:".length)
      : null;
    if (key === null || ends.targetHandle !== AGENT_IN) return refuse(null);
    // #2066: a moderator is never routed to.
    if (target.data.moderator) return refuse("moderator_binding");
    const { channelType } = source.data;
    const agentSlug = target.data.slug;
    if (
      linked(
        "binding",
        (d) =>
          d.channelType === channelType &&
          d.channelKey === key &&
          d.agentSlug === agentSlug,
      )
    ) {
      return refuse("exists");
    }
    return {
      ok: true,
      intent: { kind: "bind", channelType, channelKey: key, agentSlug },
    };
  }

  if (source.type === "agent" && target.type === "system") {
    if (ends.sourceHandle !== AGENT_OUT) return refuse(null);
    if (target.data.type === "mcp_server") return refuse("mcp_grant");
    if (source.data.moderator) return refuse("moderator_grant");
    if (target.data.missing) return refuse("plugin_missing");
    const agentSlug = source.data.slug;
    const pluginId = target.data.ref;
    if (
      linked(
        "grant",
        (d) =>
          d.agentSlug === agentSlug &&
          d.systemRef === pluginId &&
          d.enabled === true,
      )
    ) {
      return refuse("exists");
    }
    return { ok: true, intent: { kind: "grant", agentSlug, pluginId } };
  }

  if (source.type === "agent" && target.type === "agent") {
    if (ends.sourceHandle !== CONSULT_OUT || ends.targetHandle !== CONSULT_IN) {
      return refuse(null);
    }
    if (source.id === target.id) return refuse("self");
    if (source.data.moderator || target.data.moderator) {
      return refuse("moderator_consultation");
    }
    // A grant names enabled agents only (`grantTargets`).
    if (!source.data.enabled || !target.data.enabled) {
      return refuse("agent_disabled");
    }
    const from = source.data.slug;
    const to = target.data.slug;
    if (
      linked("consultation", (d) => d.agentSlug === from && d.toSlug === to)
    ) {
      return refuse("exists");
    }
    return { ok: true, intent: { kind: "consult", from, to } };
  }

  return refuse(null);
}

/**
 * The two agents a line runs between, ring to ring, when a team could be
 * meant as well as „may ask“: not the same agent, no moderator.
 */
export function peerEnds(
  graph: CanvasGraph,
  ends: Ends,
): { from: string; to: string } | null {
  const source = graph.nodes.find((node) => node.id === ends.source);
  const target = graph.nodes.find((node) => node.id === ends.target);
  if (source?.type !== "agent" || target?.type !== "agent") return null;
  if (ends.sourceHandle !== CONSULT_OUT || ends.targetHandle !== CONSULT_IN) {
    return null;
  }
  if (source.id === target.id) return null;
  if (source.data.moderator || target.data.moderator) return null;
  return { from: source.data.slug, to: target.data.slug };
}

export type Point = { x: number; y: number };

export const COLUMN_X = { channel: 0, agent: 350, system: 700 } as const;
export const COLUMN_TOP = 0;
export const NODE_GAP = 20;
export const CARD_HEIGHT = 72;
const CHANNEL_HEAD_HEIGHT = 54;
const CHAT_HEIGHT = 30;
/** Agents stand apart: the consultation lines run between them. */
export const AGENT_GAP = 52;

export function nodeHeight(
  node: CanvasNodeSpec,
  expanded: ReadonlySet<string>,
): number {
  if (node.type !== "channel") return CARD_HEIGHT;
  const rows = node.data.chats;
  const shown = visibleChats(rows, expanded.has(node.id)).length;
  const more = rows.length > CHAT_LIMIT ? 1 : 0;
  return CHANNEL_HEAD_HEIGHT + (shown + more) * CHAT_HEIGHT;
}

/** Where every node stands until somebody moves it: one column per kind. */
export function layoutCanvas(
  nodes: readonly CanvasNodeSpec[],
  expanded: ReadonlySet<string> = new Set(),
): Map<string, Point> {
  const next = { channel: COLUMN_TOP, agent: COLUMN_TOP, system: COLUMN_TOP };
  const positions = new Map<string, Point>();
  for (const node of nodes) {
    positions.set(node.id, { x: COLUMN_X[node.type], y: next[node.type] });
    next[node.type] +=
      nodeHeight(node, expanded) +
      (node.type === "agent" ? AGENT_GAP : NODE_GAP);
  }
  return positions;
}

/** Slug of the instance's default agent, when it has one. */
export function defaultAgentSlug(graph: CanvasGraph): string | null {
  const node = graph.nodes.find(
    (entry) => entry.type === "agent" && entry.data.isDefault,
  );
  return node?.type === "agent" ? node.data.slug : null;
}
