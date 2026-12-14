import { describe, expect, it } from "vitest";

import type { CanvasEdgeKind, CanvasEdgeSpec, Point } from "./canvas-model";
import { focusOrgView } from "./canvas-org-focus";
import {
  BAND_GAP,
  buildForest,
  CARD_WIDTH,
  HEADING_GAP,
  layoutOrgChart,
  LEVEL_GAP,
  ORG_AGENT_HEIGHT,
  ORG_AGENT_WIDTH,
  SIBLING_GAP,
  STREAM_GAP,
  WRAP_WIDTH,
} from "./canvas-org-layout";
import type { OrgNodeSpec, OrgViewGraph } from "./canvas-org-model";

const agent = (slug: string, area: string | null = null): OrgNodeSpec => ({
  id: `agent:${slug}`,
  type: "agent",
  data: {
    slug,
    name: slug,
    enabled: true,
    moderator: false,
    isDefault: false,
    model: null,
    description: null,
    systems: null,
    broad: false,
    area,
    access: { who: null, named: 0, channels: null },
  },
});

const entry = (slug: string): OrgNodeSpec => ({
  id: `entry:trigger:${slug}`,
  type: "entry",
  data: {
    kind: "trigger",
    agentSlug: slug,
    agentName: slug,
    count: 1,
    paused: 0,
    names: [],
  },
});

const system = (ref: string): OrgNodeSpec => ({
  id: `plugin:${ref}`,
  type: "system",
  data: {
    type: "plugin",
    ref,
    name: ref,
    pluginKind: "integration",
    version: null,
    hosts: [],
    missing: false,
    disabled: false,
    agents: 1,
  },
});

const line = (
  kind: CanvasEdgeKind,
  source: string,
  target: string,
): CanvasEdgeSpec => ({
  id: `${kind}:${source}->${target}`,
  source,
  sourceHandle: "out",
  target,
  targetHandle: "in",
  data: { kind, agentSlug: "" },
});

const team = (lead: string, member: string) =>
  line("team", `agent:${lead}`, `agent:${member}`);

const at = (positions: ReadonlyMap<string, Point>, slug: string) =>
  positions.get(`agent:${slug}`) as Point;

const mid = (point: Point) => point.x + ORG_AGENT_WIDTH / 2;

/** No two cards of the drawing lie on each other. */
function expectNoOverlap(positions: ReadonlyMap<string, Point>, height = 60) {
  const cards = [...positions.entries()];
  for (const [a, pa] of cards) {
    for (const [b, pb] of cards) {
      if (a >= b) continue;
      const apart =
        Math.abs(pa.x - pb.x) >= CARD_WIDTH || Math.abs(pa.y - pb.y) >= height;
      expect(apart, `${a} lies on ${b}`).toBe(true);
    }
  }
}

describe("buildForest", () => {
  it("puts members under their lead and trees before single cards", () => {
    const forest = buildForest(
      ["a", "b", "c", "d"],
      [
        { lead: "c", member: "a" },
        { lead: "c", member: "d" },
      ],
    );
    expect(forest.roots).toEqual(["c", "b"]);
    expect(forest.children.get("c")).toEqual(["a", "d"]);
  });

  it("keeps the first lead of an agent with two", () => {
    const forest = buildForest(
      ["a", "b", "c"],
      [
        { lead: "a", member: "c" },
        { lead: "b", member: "c" },
      ],
    );
    expect(forest.parent.get("c")).toBe("a");
    expect(forest.children.get("b")).toBeUndefined();
    expect(forest.roots).toEqual(["a", "b"]);
  });

  it("never closes a circle and ignores strangers", () => {
    const forest = buildForest(
      ["a", "b", "c"],
      [
        { lead: "a", member: "b" },
        { lead: "b", member: "c" },
        { lead: "c", member: "a" },
        { lead: "a", member: "a" },
        { lead: "x", member: "b" },
      ],
    );
    expect(forest.roots).toEqual(["a"]);
    expect(forest.parent.get("c")).toBe("b");
    expect(forest.parent.has("a")).toBe(false);
  });
});

describe("layoutOrgChart", () => {
  const TREE: OrgViewGraph = {
    nodes: [agent("lead"), agent("books"), agent("hr"), agent("clerk")],
    edges: [team("lead", "books"), team("lead", "hr"), team("books", "clerk")],
  };

  it("draws the tree from top to bottom, the lead over its members", () => {
    const { positions } = layoutOrgChart(TREE);
    const level = ORG_AGENT_HEIGHT + LEVEL_GAP;
    expect(at(positions, "lead").y).toBe(0);
    expect(at(positions, "books").y).toBe(level);
    expect(at(positions, "hr").y).toBe(level);
    expect(at(positions, "clerk").y).toBe(2 * level);
    expect(mid(at(positions, "lead"))).toBe(
      (mid(at(positions, "books")) + mid(at(positions, "hr"))) / 2,
    );
    expect(mid(at(positions, "clerk"))).toBe(mid(at(positions, "books")));
    expect(at(positions, "hr").x - at(positions, "books").x).toBe(
      ORG_AGENT_WIDTH + SIBLING_GAP,
    );
    expectNoOverlap(positions);
  });

  it("puts agents without a team on the top level, trees first", () => {
    const { positions, headings } = layoutOrgChart({
      nodes: [agent("alone"), ...TREE.nodes],
      edges: TREE.edges,
    });
    expect(at(positions, "alone").y).toBe(0);
    expect(at(positions, "alone").x).toBeGreaterThan(at(positions, "hr").x);
    expect(headings).toEqual([
      { row: "agents", position: { x: 0, y: expect.any(Number) } },
    ]);
    expectNoOverlap(positions);
  });

  it("wraps many roots into bands instead of one long row", () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      agent(`a${String(index).padStart(2, "0")}`),
    );
    const { positions } = layoutOrgChart({ nodes: many, edges: [] });
    const points = [...positions.values()];
    const tops = [...new Set(points.map((point) => point.y))];
    expect(tops.length).toBeGreaterThan(1);
    expect(tops[1] - tops[0]).toBe(ORG_AGENT_HEIGHT + BAND_GAP);
    expect(
      Math.max(...points.map((point) => point.x)) + CARD_WIDTH,
    ).toBeLessThanOrEqual(WRAP_WIDTH);
    expectNoOverlap(positions);
  });

  it("stands agents of one area beside each other", () => {
    const { positions } = layoutOrgChart({
      nodes: [agent("z", "A"), agent("m", "B"), agent("a", "A")],
      edges: [],
    });
    const order = ["a", "z", "m"].map((slug) => at(positions, slug).x);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("does not break on an agent with two leads", () => {
    const { positions } = layoutOrgChart({
      nodes: [agent("a"), agent("b"), agent("c")],
      edges: [team("a", "c"), team("b", "c")],
    });
    expect(positions.size).toBe(3);
    expect(mid(at(positions, "c"))).toBe(mid(at(positions, "a")));
    expect(at(positions, "b").y).toBe(0);
    expectNoOverlap(positions);
  });

  describe("with an agent in focus", () => {
    const view: OrgViewGraph = {
      nodes: [
        entry("books"),
        ...TREE.nodes,
        system("odoo"),
        system("datev"),
        system("mail"),
      ],
      edges: [
        ...TREE.edges,
        line("entry", "entry:trigger:books", "agent:books"),
        line("grant", "agent:books", "plugin:odoo"),
        line("grant", "agent:books", "plugin:datev"),
        line("grant", "agent:books", "plugin:mail"),
      ],
    };
    const plain = layoutOrgChart(focusOrgView(view, null)).positions;
    const { positions, headings } = layoutOrgChart(focusOrgView(view, "books"));
    const books = at(positions, "books");

    it("opens what reaches it on the left and what it reaches on the right", () => {
      const beside = CARD_WIDTH + STREAM_GAP;
      expect(positions.get("entry:trigger:books")).toEqual({
        x: books.x - beside,
        y: books.y,
      });
      const right = books.x + ORG_AGENT_WIDTH + STREAM_GAP;
      expect(positions.get("plugin:odoo")).toEqual({
        x: right,
        y: books.y,
      });
      expect(positions.get("plugin:datev")?.x).toBe(right);
      expect(positions.get("plugin:datev")?.y).toBeGreaterThan(books.y);
      expect(headings).toContainEqual({
        row: "systems",
        position: { x: right, y: books.y - HEADING_GAP },
      });
    });

    it("keeps the tree and only moves it apart", () => {
      for (const slug of ["lead", "books", "hr", "clerk"]) {
        expect(positions.has(`agent:${slug}`)).toBe(true);
      }
      expect(at(positions, "books").y).toBe(at(plain, "books").y);
      expect(at(positions, "hr").y).toBe(at(plain, "hr").y);
      // Three systems stand taller than a card: the level below moves down.
      expect(at(positions, "clerk").y).toBeGreaterThan(at(plain, "clerk").y);
      expect(at(positions, "hr").x - books.x).toBeGreaterThan(
        at(plain, "hr").x - at(plain, "books").x,
      );
      expect(mid(at(positions, "clerk"))).toBe(mid(books));
      expectNoOverlap(positions);
    });
  });

  it("is deterministic", () => {
    expect(layoutOrgChart(TREE)).toEqual(layoutOrgChart(TREE));
  });
});
