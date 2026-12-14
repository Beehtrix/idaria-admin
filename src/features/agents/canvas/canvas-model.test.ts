import { describe, expect, it } from "vitest";

import type { AdminAgentDto, PluginCatalogEntryDto } from "@/lib/core/agents";
import type { AdminChannelDto } from "@/lib/core/channels";

import {
  AGENT_IN,
  AGENT_OUT,
  agentNodeId,
  buildCanvasGraph,
  type CanvasSources,
  channelNodeId,
  CHAT_LIMIT,
  chatHandle,
  classifyConnection,
  CONSULT_IN,
  CONSULT_OUT,
  grantState,
  holdersOf,
  isKernelCapabilityRef,
  layoutCanvas,
  mcpNodeId,
  pluginNodeId,
  visibleChats,
} from "./canvas-model";

function agent(slug: string, patch: Partial<AdminAgentDto> = {}) {
  return {
    id: `id-${slug}`,
    slug,
    name: slug.toUpperCase(),
    description: null,
    privacy_profile: "default",
    status: "enabled",
    created_at: "",
    updated_at: "",
    active: true,
    memory_scope: [],
    plugins: [],
    bindings: [],
    ...patch,
  } satisfies AdminAgentDto;
}

function plugin(id: string, patch: Partial<PluginCatalogEntryDto> = {}) {
  return {
    id,
    name: id,
    kind: "integration",
    version: "1.0.0",
    multi_instance: true,
    privacy_class: "default",
    memory_reads: [],
    memory_writes: [],
    network_outbound: [],
    setup_fields: [],
    depends_on: [],
    capability: true,
    ...patch,
  } satisfies PluginCatalogEntryDto;
}

function chat(
  key: string,
  patch: Partial<AdminChannelDto> = {},
): AdminChannelDto {
  return {
    channel_type: "teams",
    channel_key: key,
    label: key,
    origin_plugin_id: "@idaria/channel-teams",
    bound_agent_slug: null,
    bound_agent_status: null,
    bound_agent_name: null,
    stale: false,
    ...patch,
  };
}

function sources(patch: Partial<CanvasSources> = {}): CanvasSources {
  return {
    agents: [],
    defaultAgentId: null,
    channels: undefined,
    catalog: undefined,
    mcpServers: undefined,
    consultations: [],
    ...patch,
  };
}

const TEAMS = plugin("@idaria/channel-teams", {
  kind: "channel",
  capability: false,
  channel_types: ["teams"],
});

describe("buildCanvasGraph", () => {
  it("shows a channel of an installed channel plugin without any chat", () => {
    const graph = buildCanvasGraph(sources({ catalog: [TEAMS] }));
    expect(graph.nodes).toEqual([
      {
        id: channelNodeId("teams"),
        type: "channel",
        data: {
          channelType: "teams",
          pluginId: "@idaria/channel-teams",
          chats: [],
        },
      },
    ]);
  });

  it("links a bound chat to its agent and lists bound ones first", () => {
    const graph = buildCanvasGraph(
      sources({
        agents: [agent("mira")],
        channels: {
          channels: [
            chat("a-open"),
            chat("b-bound", {
              bound_agent_slug: "mira",
              bound_agent_status: "enabled",
            }),
          ],
          agents: [],
          instance_default_slug: null,
          directory_types: [],
        },
      }),
    );
    const channel = graph.nodes.find((node) => node.type === "channel");
    expect(
      channel?.type === "channel" && channel.data.chats.map((row) => row.key),
    ).toEqual(["b-bound", "a-open"]);
    expect(graph.edges).toEqual([
      {
        id: "binding:teams:b-bound",
        source: channelNodeId("teams"),
        sourceHandle: chatHandle("b-bound"),
        target: agentNodeId("mira"),
        targetHandle: AGENT_IN,
        data: {
          kind: "binding",
          agentSlug: "mira",
          channelType: "teams",
          channelKey: "b-bound",
        },
      },
    ]);
  });

  it("draws no line for a binding to an agent that is gone, and marks the row", () => {
    const graph = buildCanvasGraph(
      sources({
        channels: {
          channels: [
            chat("c", {
              bound_agent_slug: "gone",
              bound_agent_status: "deleted",
            }),
          ],
          agents: [],
          instance_default_slug: null,
          directory_types: [],
        },
      }),
    );
    expect(graph.edges).toEqual([]);
    const channel = graph.nodes[0];
    expect(
      channel?.type === "channel" && channel.data.chats[0]?.unavailable,
    ).toBe(true);
  });

  it("derives one routing line per channel for the default and an own identity", () => {
    const graph = buildCanvasGraph(
      sources({
        agents: [agent("mira", { own_bot_channels: ["teams"] }), agent("otto")],
        defaultAgentId: "id-mira",
        catalog: [TEAMS],
      }),
    );
    expect(graph.edges.map((edge) => [edge.id, edge.data])).toEqual([
      [
        "routing:teams:mira",
        {
          kind: "routing",
          agentSlug: "mira",
          channelType: "teams",
          isDefault: true,
          ownBot: true,
        },
      ],
    ]);
  });

  it("offers capability plugins only, and keeps a row whose package is gone", () => {
    const graph = buildCanvasGraph(
      sources({
        agents: [
          agent("mira", {
            plugins: [
              { id: "@idaria/odoo", config: {}, enabled: true },
              { id: "@idaria/jira", config: {}, enabled: false },
              { id: "@idaria/lost", config: {}, enabled: true },
            ],
          }),
        ],
        catalog: [
          TEAMS,
          plugin("@idaria/odoo", { name: "Odoo" }),
          plugin("@idaria/jira", { name: "Jira" }),
          plugin("@idaria/llm", { kind: "model", capability: false }),
        ],
      }),
    );
    const systems = graph.nodes.filter((node) => node.type === "system");
    expect(systems.map((node) => node.id)).toEqual([
      pluginNodeId("@idaria/lost"),
      pluginNodeId("@idaria/jira"),
      pluginNodeId("@idaria/odoo"),
    ]);
    const lost = systems[0];
    expect(lost?.type === "system" && lost.data.missing).toBe(true);
    const grants = graph.edges.filter((edge) => edge.data.kind === "grant");
    expect(
      grants.map((edge) => [edge.data.systemRef, edge.data.enabled]),
    ).toEqual([
      ["@idaria/odoo", true],
      ["@idaria/jira", false],
      ["@idaria/lost", true],
    ]);
  });

  it("#2423 marks the instance default's grants as not in effect and does not count it as a holder", () => {
    const reach = {
      systems: [],
      connected_systems: 1,
      covers_every_system: false,
      broad: false,
      instance_default: true,
      inactive_grants: [
        {
          key: "plugin:@idaria/odoo",
          type: "plugin" as const,
          ref: "@idaria/odoo",
          name: "Odoo",
        },
      ],
    };
    const graph = buildCanvasGraph(
      sources({
        agents: [
          agent("fallback", {
            plugins: [{ id: "@idaria/odoo", config: {}, enabled: true }],
            reach,
          }),
          agent("mira", {
            plugins: [{ id: "@idaria/odoo", config: {}, enabled: true }],
          }),
        ],
        catalog: [plugin("@idaria/odoo", { name: "Odoo" })],
      }),
    );
    const grants = graph.edges.filter((edge) => edge.data.kind === "grant");
    expect(
      grants.map((edge) => [edge.data.agentSlug, edge.data.inactive ?? false]),
    ).toEqual([
      ["fallback", true],
      ["mira", false],
    ]);
    const odoo = graph.nodes.find(
      (node) => node.id === pluginNodeId("@idaria/odoo"),
    );
    expect(odoo?.type === "system" && odoo.data.agents).toBe(1);
  });

  it("#2423 an older middleware without instance_default reads as before", () => {
    const graph = buildCanvasGraph(
      sources({
        agents: [
          agent("fallback", {
            plugins: [{ id: "@idaria/odoo", config: {}, enabled: true }],
          }),
        ],
        catalog: [plugin("@idaria/odoo", { name: "Odoo" })],
      }),
    );
    const grant = graph.edges.find((edge) => edge.data.kind === "grant");
    expect(grant?.data.inactive).toBeUndefined();
  });

  it("falls back to the manifest kind on a middleware without the capability flag", () => {
    const graph = buildCanvasGraph(
      sources({
        catalog: [
          plugin("@idaria/odoo", { capability: undefined }),
          plugin("@idaria/kg", {
            kind: "system-function",
            capability: undefined,
          }),
        ],
      }),
    );
    expect(graph.nodes.map((node) => node.id)).toEqual([
      pluginNodeId("@idaria/odoo"),
    ]);
  });

  it("shows MCP servers from the list and from an agent's reach", () => {
    const graph = buildCanvasGraph(
      sources({
        agents: [
          agent("mira", {
            reach: {
              systems: [
                {
                  key: "mcp:s2",
                  type: "mcp_server",
                  ref: "s2",
                  name: "Wiki",
                  read: true,
                  write: false,
                  declared: true,
                  via: ["grant", "@idaria/odoo"],
                },
              ],
              connected_systems: 2,
              covers_every_system: false,
              broad: false,
            },
          }),
        ],
        mcpServers: [{ id: "s1", name: "Files", status: "disabled" }],
      }),
    );
    const servers = graph.nodes.filter((node) => node.type === "system");
    expect(
      servers.map((node) => node.type === "system" && node.data.disabled),
    ).toEqual([true, false]);
    expect(graph.edges).toEqual([
      {
        id: "mcp:mira:s2",
        source: agentNodeId("mira"),
        sourceHandle: AGENT_OUT,
        target: mcpNodeId("s2"),
        targetHandle: AGENT_IN,
        data: {
          kind: "mcp",
          agentSlug: "mira",
          systemRef: "s2",
          via: ["@idaria/odoo"],
          read: true,
          write: false,
        },
      },
    ]);
  });

  it("draws a consultation only between agents that exist", () => {
    const grant = (from: string, to: string) => ({
      from,
      to,
      channelScope: null,
      allowedCapabilities: [],
      memoryAccess: "none" as const,
      disclosure: {},
      maxCallsPerTurn: 2,
      maxCallsPerDay: 50,
      createdBy: "",
      createdAt: "",
      updatedBy: null,
      updatedAt: "",
    });
    const graph = buildCanvasGraph(
      sources({
        agents: [agent("mira"), agent("otto", { own_bot_channels: ["teams"] })],
        consultations: [grant("mira", "otto"), grant("mira", "gone")],
      }),
    );
    // ADR 0379 — where the asked agent can answer as itself.
    const lines = graph.edges.filter(
      (edge) => edge.data.kind === "consultation",
    );
    expect(lines.map((edge) => edge.id)).toEqual(["consultation:mira:otto"]);
    expect(lines[0]?.data.ownChannels).toEqual(["teams"]);
  });
});

describe("visibleChats", () => {
  const rows = Array.from({ length: CHAT_LIMIT + 3 }, (_, index) => ({
    key: `k${index}`,
    label: `k${index}`,
    boundSlug: index >= CHAT_LIMIT ? "mira" : null,
    unavailable: false,
    stale: false,
    quiet: false,
  }));

  it("never hides a bound chat behind the limit", () => {
    const shown = visibleChats(rows, false);
    expect(shown).toHaveLength(CHAT_LIMIT);
    expect(shown.filter((row) => row.boundSlug !== null)).toHaveLength(3);
  });

  it("lists everything once expanded", () => {
    expect(visibleChats(rows, true)).toHaveLength(rows.length);
  });
});

describe("classifyConnection", () => {
  const graph = buildCanvasGraph(
    sources({
      agents: [
        agent("mira", {
          plugins: [{ id: "@idaria/odoo", config: {}, enabled: true }],
          bindings: [],
        }),
        agent("otto", {
          plugins: [{ id: "@idaria/odoo", config: {}, enabled: false }],
        }),
        agent("fay", { blueprint: "moderator" }),
        agent("off", { status: "disabled" }),
      ],
      channels: {
        channels: [
          chat("c1", {
            bound_agent_slug: "mira",
            bound_agent_status: "enabled",
          }),
          chat("c2"),
        ],
        agents: [],
        instance_default_slug: null,
        directory_types: [],
      },
      catalog: [TEAMS, plugin("@idaria/odoo")],
      mcpServers: [{ id: "s1", name: "Files", status: "enabled" }],
    }),
  );
  const bind = (key: string, slug: string) =>
    classifyConnection(graph, {
      source: channelNodeId("teams"),
      sourceHandle: chatHandle(key),
      target: agentNodeId(slug),
      targetHandle: AGENT_IN,
    });
  const grant = (slug: string, target: string) =>
    classifyConnection(graph, {
      source: agentNodeId(slug),
      sourceHandle: AGENT_OUT,
      target,
      targetHandle: AGENT_IN,
    });
  const consult = (from: string, to: string) =>
    classifyConnection(graph, {
      source: agentNodeId(from),
      sourceHandle: CONSULT_OUT,
      target: agentNodeId(to),
      targetHandle: CONSULT_IN,
    });

  it("binds a chat, also one bound elsewhere", () => {
    expect(bind("c2", "otto")).toEqual({
      ok: true,
      intent: {
        kind: "bind",
        channelType: "teams",
        channelKey: "c2",
        agentSlug: "otto",
      },
    });
    expect(bind("c1", "otto").ok).toBe(true);
  });

  it("refuses a binding that exists and one to a moderator", () => {
    expect(bind("c1", "mira")).toEqual({ ok: false, reason: "exists" });
    expect(bind("c2", "fay")).toEqual({
      ok: false,
      reason: "moderator_binding",
    });
  });

  it("grants a plugin, and switches a disabled grant back on", () => {
    const odoo = pluginNodeId("@idaria/odoo");
    expect(grant("otto", odoo)).toEqual({
      ok: true,
      intent: { kind: "grant", agentSlug: "otto", pluginId: "@idaria/odoo" },
    });
    expect(grant("mira", odoo)).toEqual({ ok: false, reason: "exists" });
    expect(grant("fay", odoo)).toEqual({
      ok: false,
      reason: "moderator_grant",
    });
  });

  it("never grants an MCP server through a line", () => {
    expect(grant("mira", mcpNodeId("s1"))).toEqual({
      ok: false,
      reason: "mcp_grant",
    });
  });

  it("opens a consultation between two enabled standard agents only", () => {
    expect(consult("mira", "otto")).toEqual({
      ok: true,
      intent: { kind: "consult", from: "mira", to: "otto" },
    });
    expect(consult("mira", "mira")).toEqual({ ok: false, reason: "self" });
    expect(consult("mira", "fay")).toEqual({
      ok: false,
      reason: "moderator_consultation",
    });
    expect(consult("mira", "off")).toEqual({
      ok: false,
      reason: "agent_disabled",
    });
  });

  it("gives no reason for ends that do not belong together", () => {
    expect(
      classifyConnection(graph, {
        source: agentNodeId("mira"),
        sourceHandle: AGENT_OUT,
        target: agentNodeId("otto"),
        targetHandle: AGENT_IN,
      }),
    ).toEqual({ ok: false, reason: null });
  });
});

describe("layoutCanvas", () => {
  it("stacks each kind in its own column and makes room for an expanded channel", () => {
    const many = Array.from({ length: CHAT_LIMIT + 4 }, (_, index) =>
      chat(`k${index}`),
    );
    const graph = buildCanvasGraph(
      sources({
        agents: [agent("mira"), agent("otto")],
        channels: {
          channels: [...many, chat("d1", { channel_type: "zulip" })],
          agents: [],
          instance_default_slug: null,
          directory_types: [],
        },
        catalog: [plugin("@idaria/odoo")],
      }),
    );
    const closed = layoutCanvas(graph.nodes);
    const open = layoutCanvas(graph.nodes, new Set([channelNodeId("teams")]));
    const x = (id: string) => closed.get(id)?.x;
    expect(
      new Set([
        x(channelNodeId("teams")),
        x(agentNodeId("mira")),
        x(pluginNodeId("@idaria/odoo")),
      ]).size,
    ).toBe(3);
    expect(closed.get(agentNodeId("otto"))?.y).toBeGreaterThan(
      closed.get(agentNodeId("mira"))?.y ?? 0,
    );
    expect(open.get(channelNodeId("zulip"))?.y).toBeGreaterThan(
      closed.get(channelNodeId("zulip"))?.y ?? 0,
    );
  });
});

describe("#2423 grant state and holders", () => {
  it("tells an enabled, a switched-off and a not-in-effect grant apart", () => {
    expect(grantState({ enabled: true })).toEqual({
      status: "enabled",
      showAccess: true,
    });
    expect(grantState({ enabled: false, inactive: true })).toEqual({
      status: "off",
      showAccess: false,
    });
    expect(grantState({ enabled: true, inactive: true })).toEqual({
      status: "inactive",
      showAccess: false,
    });
  });

  it("does not count the instance default as a plugin holder; a kernel ref is no system", () => {
    const row = [{ id: "@idaria/odoo", config: {}, enabled: true }];
    const agents = [
      agent("fallback", {
        plugins: row,
        reach: {
          systems: [],
          connected_systems: 1,
          covers_every_system: false,
          broad: false,
          instance_default: true,
        },
      }),
      agent("mira", { plugins: row }),
    ];
    expect(
      holdersOf(agents, "@idaria/odoo", "plugin").map((a) => a.slug),
    ).toEqual(["mira"]);
    expect(isKernelCapabilityRef("kernel:sandbox")).toBe(true);
    expect(isKernelCapabilityRef("@idaria/odoo")).toBe(false);
  });
});
