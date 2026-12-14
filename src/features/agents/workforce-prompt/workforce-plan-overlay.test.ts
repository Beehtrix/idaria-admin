import { describe, expect, it } from "vitest";

import type { AdminAgentDto } from "@/lib/core/agents";

import de from "../../../../messages/de/agent_workforce.json";
import en from "../../../../messages/en/agent_workforce.json";
import { teamsOfAgents } from "../canvas/canvas-team-api";
import type { WorkforcePlan, WorkforceStep } from "./workforce-plan-api";
import {
  overlayAgents,
  overlayConsultations,
  overlayIdentities,
  planAgentStanding,
  planDrafts,
} from "./workforce-plan-overlay";

const existing = (slug: string): AdminAgentDto => ({
  id: slug,
  slug,
  name: slug,
  description: null,
  privacy_profile: "default",
  status: "enabled",
  created_at: "",
  updated_at: "",
  active: true,
  memory_scope: [],
  plugins: [{ id: "routines", config: {}, enabled: true }],
  bindings: [],
});

const PLAN: WorkforcePlan = {
  version: 1,
  summary: "",
  agents: [
    {
      slug: "lead",
      name: "Lead",
      role: "Leads",
      capabilities: [],
      available_to_everyone: false,
    },
    {
      slug: "books",
      name: "Books",
      capabilities: ["odoo"],
      available_to_everyone: false,
    },
  ],
  teams: [{ lead: "lead", members: ["books"] }],
  consultations: [{ from: "lead", to: "books", disclosure: "aggregate" }],
  open_points: [],
};

const step = (kind: WorkforceStep["kind"], agent: string): WorkforceStep => ({
  id: `${kind}:${agent}`,
  kind,
  agent,
  request: { method: "POST", path: "/api/v1/x", body: {} },
});

describe("workforce plan on the org chart", () => {
  const drafts = planDrafts(PLAN, [
    step("agent.create", "lead"),
    step("agent.capability", "books"),
  ]);

  it("tells new agents from changed ones", () => {
    expect([...drafts]).toEqual([
      ["lead", "new"],
      ["books", "changed"],
    ]);
  });

  it("adds the new agents and the plan's teams, so the tree draws them", () => {
    const agents = overlayAgents([existing("books")], PLAN, drafts);
    expect(agents.map((agent) => agent.slug)).toEqual(["books", "lead"]);
    expect(teamsOfAgents(agents)).toEqual([{ lead: "lead", member: "books" }]);
    // A new agent is available to nobody until the administrator says otherwise.
    expect(agents[1]?.availability).toEqual({
      everyone: false,
      channels: null,
      principals: [],
    });
  });

  it("shows planned grants beside the held ones, without changing the input", () => {
    const books = existing("books");
    const [shown] = overlayAgents([books], PLAN, drafts);
    expect(shown?.plugins.map((plugin) => plugin.id)).toEqual([
      "routines",
      "odoo",
    ]);
    expect(books.plugins).toHaveLength(1);
  });

  it("gives a new agent a card without a picture and with its role", () => {
    const identities = overlayIdentities(new Map(), PLAN);
    expect(identities.get("lead")).toEqual({
      avatarUrl: null,
      accentColor: null,
      shortDescription: "Leads",
    });
  });

  it("adds the planned consultations once", () => {
    const first = overlayConsultations([], PLAN);
    expect(first.map((grant) => [grant.from, grant.to])).toEqual([
      ["lead", "books"],
    ]);
    expect(overlayConsultations(first, PLAN)).toHaveLength(1);
  });
});

describe("draft card wording", () => {
  it("names a draft once, as new or as changing, in both languages", () => {
    for (const messages of [de, en]) {
      const { card } = messages;
      const word = messages === de ? "Entwurf" : "draft";
      for (const kind of ["new", "changed"] as const) {
        expect(card[`draft_${kind}`]).toContain(`${word} · `);
        // The accessible name gets the word once, from the card itself.
        expect(card[`draft_name_${kind}`]).toContain("{label}");
        expect(card[`draft_name_${kind}`]).not.toContain(word);
      }
      expect(card.draft_new).not.toBe(card.draft_changed);
    }
  });
});

describe("planAgentStanding", () => {
  it("is a proposal while no step writes to an existing agent", () => {
    const drafts = new Map<string, "new" | "changed">([
      ["fresh", "new"],
      ["touched", "changed"],
    ]);
    expect(planAgentStanding(drafts, "fresh")).toBe("new");
    expect(planAgentStanding(drafts, "touched")).toBe("changed");
    expect(planAgentStanding(drafts, "waiting")).toBe("proposal");
    expect(planAgentStanding(null, "waiting")).toBe("proposal");
  });
});
