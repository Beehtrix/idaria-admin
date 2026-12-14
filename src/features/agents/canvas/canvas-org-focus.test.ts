import { describe, expect, it } from "vitest";

import type { AdminAgentDto } from "@/lib/core/agents";
import type { ConsultationGrantDto } from "@/lib/core/consultation";

import {
  agentNodeId,
  buildCanvasGraph,
  type CanvasEdgeKind,
  type CanvasEdgeSpec,
  channelNodeId,
  pluginNodeId,
} from "./canvas-model";
import { drawingOf } from "./canvas-org-flow";
import { focusOrgView, isPeerEdge } from "./canvas-org-focus";
import { layoutOrgChart } from "./canvas-org-layout";
import {
  buildOrgView,
  entryNodeId,
  type OrgNodeSpec,
  type OrgViewGraph,
} from "./canvas-org-model";
import { teamsOfAgents } from "./canvas-team-api";

const node = (id: string, type: OrgNodeSpec["type"]) =>
  ({
    id,
    type,
    data: {
      chats: [],
      slug: id.replace(/^agent:/, ""),
      name: id,
      area: null,
    },
  }) as unknown as OrgNodeSpec;

function edge(
  kind: CanvasEdgeKind,
  source: string,
  target: string,
): CanvasEdgeSpec {
  return {
    id: `${kind}:${source}>${target}`,
    source,
    sourceHandle: "out",
    target,
    targetHandle: "in",
    data: { kind, agentSlug: "" },
  };
}

const LEAD = agentNodeId("lead");
const BOOKS = agentNodeId("books");
const HR = agentNodeId("hr");
const LONER = agentNodeId("loner");
const TEAMS = channelNodeId("teams");
const WEB = channelNodeId("web");
const ODOO = pluginNodeId("odoo");
const MAIL = pluginNodeId("mail");
const ROUTINE = entryNodeId("routine", "books");
const HOST = "external:odoo.example";
const OTHER_HOST = "external:mail.example";

/** A lead with two members; both members reach Odoo, the lead reaches mail. */
const VIEW: OrgViewGraph = {
  nodes: [
    node(ROUTINE, "entry"),
    node(TEAMS, "channel"),
    node(WEB, "channel"),
    node(LEAD, "agent"),
    node(BOOKS, "agent"),
    node(HR, "agent"),
    node(LONER, "agent"),
    node(ODOO, "system"),
    node(MAIL, "system"),
    node(HOST, "external"),
    node(OTHER_HOST, "external"),
  ],
  edges: [
    edge("routing", TEAMS, LEAD),
    edge("routing", TEAMS, BOOKS),
    edge("access", WEB, HR),
    edge("entry", ROUTINE, BOOKS),
    edge("grant", BOOKS, ODOO),
    edge("grant", HR, ODOO),
    edge("grant", LEAD, MAIL),
    edge("external", ODOO, HOST),
    edge("external", MAIL, OTHER_HOST),
    edge("team", LEAD, BOOKS),
    edge("team", LEAD, HR),
    edge("consultation", LEAD, BOOKS),
    edge("consultation", HR, LONER),
  ],
};

const ids = (items: ReadonlyArray<{ id: string }>) =>
  items.map((item) => item.id).sort();

describe("focusOrgView without a focus", () => {
  it("shows only the agents and the lines between them", () => {
    const shown = focusOrgView(VIEW, null);
    expect(ids(shown.nodes)).toEqual([BOOKS, HR, LEAD, LONER].sort());
    expect(shown.edges.every(isPeerEdge)).toBe(true);
    expect(shown.edges).toHaveLength(4);
    expect(shown.muted).toBeUndefined();
  });

  it("falls back to that when the agent in focus is gone", () => {
    expect(focusOrgView(VIEW, "vanished")).toEqual(focusOrgView(VIEW, null));
  });

  it("needs no heading besides the agents' own", () => {
    const { headings } = layoutOrgChart(focusOrgView(VIEW, null));
    expect(headings.map((heading) => heading.row)).toEqual(["agents"]);
  });
});

describe("focusOrgView with an agent in focus", () => {
  const shown = focusOrgView(VIEW, "books");

  it("adds what reaches the agent and what it reaches", () => {
    expect(ids(shown.nodes)).toEqual(
      [BOOKS, HR, LEAD, LONER, ROUTINE, TEAMS, ODOO, HOST].sort(),
    );
  });

  it("draws the agent's own lines, not those of its colleagues", () => {
    expect(ids(shown.edges.filter((line) => !isPeerEdge(line)))).toEqual(
      [
        edge("routing", TEAMS, BOOKS),
        edge("entry", ROUTINE, BOOKS),
        edge("grant", BOOKS, ODOO),
        edge("external", ODOO, HOST),
      ]
        .map((line) => line.id)
        .sort(),
    );
  });

  it("keeps every line between agents and takes back the foreign ones", () => {
    expect(shown.edges.filter(isPeerEdge)).toHaveLength(4);
    expect([...(shown.muted ?? [])].sort()).toEqual(
      [
        HR,
        LONER,
        edge("team", LEAD, HR).id,
        edge("consultation", HR, LONER).id,
      ].sort(),
    );
  });

  it("leaves colleagues linked to the agent as they are", () => {
    const lead = focusOrgView(VIEW, "lead");
    expect(lead.muted?.has(BOOKS)).toBe(false);
    expect(lead.muted?.has(HR)).toBe(false);
    expect(lead.muted?.has(LONER)).toBe(true);
    // Mail and its host belong to the lead, Odoo to its members only.
    expect(ids(lead.nodes)).toContain(MAIL);
    expect(ids(lead.nodes)).toContain(OTHER_HOST);
    expect(ids(lead.nodes)).not.toContain(ODOO);
  });

  it("names the agent in focus and what stands beside it", () => {
    expect(shown.focus).toBe(BOOKS);
    const { headings } = layoutOrgChart(shown);
    expect(headings.map((heading) => heading.row).sort()).toEqual(
      ["agents", "entries", "externals", "systems"].sort(),
    );
  });
});

function agent(slug: string) {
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
  } as AdminAgentDto;
}

describe("team lines", () => {
  const graph = buildCanvasGraph({
    agents: [agent("lead"), agent("books"), agent("hr")],
    defaultAgentId: null,
    channels: { channels: [], directory_types: [] } as never,
    catalog: [],
    mcpServers: [],
    consultations: [],
  });
  const sources = {
    triggers: undefined,
    routines: undefined,
    teams: [
      { lead: "lead", member: "books" },
      { lead: "lead", member: "hr" },
      { lead: "lead", member: "unknown" },
    ],
  };

  it("draws one from the lead to every member on the canvas", () => {
    const view = buildOrgView(graph, new Set(), new Set(), sources);
    const teams = view.edges.filter((line) => line.data.kind === "team");
    expect(teams.map((line) => [line.source, line.target])).toEqual([
      [LEAD, BOOKS],
      [LEAD, HR],
    ]);
    expect(teams[0]?.data).toEqual({
      kind: "team",
      agentSlug: "lead",
      toSlug: "books",
    });
  });

  it("marks the line of a further lead, never the first one", () => {
    const view = buildOrgView(graph, new Set(), new Set(), {
      ...sources,
      teams: [
        { lead: "lead", member: "books" },
        { lead: "hr", member: "books" },
        { lead: "lead", member: "hr" },
      ],
    });
    const teams = view.edges.filter((line) => line.data.kind === "team");
    expect(teams.map((line) => [line.id, line.data.extraLead])).toEqual([
      ["team:lead:books", undefined],
      ["team:hr:books", true],
      ["team:lead:hr", undefined],
    ]);
  });

  it("draws no second line where the lead may ask through the team", () => {
    const grant = (from: string, to: string) =>
      ({ from, to }) as ConsultationGrantDto;
    const asking = buildCanvasGraph({
      agents: [agent("lead"), agent("books"), agent("hr")],
      defaultAgentId: null,
      channels: { channels: [], directory_types: [] } as never,
      catalog: [],
      mcpServers: [],
      consultations: [
        grant("lead", "books"),
        grant("hr", "lead"),
        grant("hr", "books"),
      ],
    });
    const view = buildOrgView(asking, new Set(), new Set(), sources);
    const asks = view.edges.filter((line) => line.data.kind === "consultation");
    expect(asks.map((line) => [line.id, line.data.alongTeam])).toEqual([
      ["consultation:hr:lead", "up"],
      ["consultation:hr:books", undefined],
    ]);
  });

  it("draws none without the source", () => {
    const view = buildOrgView(graph, new Set(), new Set());
    expect(view.edges.some((line) => line.data.kind === "team")).toBe(false);
  });

  it("reach the drawing, focused or not", () => {
    const folds = { channels: new Set<string>(), systems: new Set<string>() };
    const all = drawingOf("org", graph, folds, new Set(), sources);
    expect(all.graph.edges).toHaveLength(2);
    const focused = drawingOf("org", graph, folds, new Set(), sources, "hr");
    expect(focused.layout === "org" && focused.graph.muted).toEqual(
      new Set([BOOKS, "team:lead:books"]),
    );
  });
});

describe("teamsOfAgents", () => {
  const withTeam = (slug: string, team: unknown) =>
    ({ ...agent(slug), team }) as AdminAgentDto;

  it("reads the relation from either end and keeps a pair once", () => {
    expect(
      teamsOfAgents([
        withTeam("lead", { lead: null, members: ["books", "hr"] }),
        withTeam("books", { lead: "lead", members: [] }),
        withTeam("hr", { lead: "lead", members: [] }),
      ]),
    ).toEqual([
      { lead: "lead", member: "books" },
      { lead: "lead", member: "hr" },
    ]);
  });

  it("draws nothing on a kernel that predates teams", () => {
    expect(teamsOfAgents([agent("a"), agent("b")])).toEqual([]);
  });

  it("drops what is no relation", () => {
    expect(
      teamsOfAgents([
        withTeam("a", { lead: "a", members: ["a", "", 4, "b"] }),
        withTeam("c", "team"),
        withTeam("d", { lead: 7, members: "b" }),
      ]),
    ).toEqual([{ lead: "a", member: "b" }]);
  });
});
