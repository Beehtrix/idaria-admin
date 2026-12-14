import { describe, expect, it } from "vitest";

import type { WorkforcePlan, WorkforceStep } from "./workforce-plan-api";
import { stepPath } from "./workforce-plan-api";
import {
  countRuns,
  initialRuns,
  membersWithSeveralLeads,
  newAgentSlugs,
  personalityAxes,
  plannedLeadAvailability,
  planSystems,
  proposalText,
  withConfirmedChange,
  withoutAgent,
  withoutCapability,
  withRunState,
} from "./workforce-plan-logic";

const PLAN: WorkforcePlan = {
  version: 1,
  summary: "",
  agents: [
    {
      slug: "lead",
      name: "Lead",
      capabilities: [],
      available_to_everyone: false,
    },
    {
      slug: "books",
      name: "Books",
      capabilities: ["odoo", "routines"],
      personality: { axes: { warmth: 55, formality: 90, humor: 10 } },
      available_to_everyone: false,
    },
  ],
  teams: [{ lead: "lead", members: ["books"] }],
  consultations: [{ from: "lead", to: "books", disclosure: "none" }],
  open_points: [{ agent: "books", kind: "question", text: "?" }],
};

const step = (id: string, runnable = true): WorkforceStep => ({
  id,
  kind: id.startsWith("agent.create") ? "agent.create" : "team.member",
  agent: id.split(":")[1] ?? "",
  request: runnable ? { method: "POST", path: "/api/v1/x", body: {} } : null,
});

describe("workforce plan edits", () => {
  it("removes a new agent together with the relations that named it", () => {
    const next = withoutAgent(PLAN, "books", true);
    expect(next.agents.map((agent) => agent.slug)).toEqual(["lead"]);
    expect(next.teams).toEqual([]);
    expect(next.consultations).toEqual([]);
    expect(next.open_points).toEqual([]);
  });

  it("keeps the relations of an existing agent that leaves the plan", () => {
    const next = withoutAgent(PLAN, "books", false);
    expect(next.teams).toEqual(PLAN.teams);
    expect(next.consultations).toEqual(PLAN.consultations);
  });

  it("removes one capability and leaves the plan it was given untouched", () => {
    const next = withoutCapability(PLAN, "books", "odoo");
    expect(next.agents[1]?.capabilities).toEqual(["routines"]);
    expect(PLAN.agents[1]?.capabilities).toEqual(["odoo", "routines"]);
  });

  it("orders personality axes by their distance from neutral", () => {
    const books = PLAN.agents[1];
    expect(books && personalityAxes(books).map((entry) => entry.axis)).toEqual([
      "formality",
      "humor",
      "warmth",
    ]);
  });
});

describe("workforce step runs", () => {
  it("skips what the instance cannot run and counts what a failure left", () => {
    const runs = initialRuns([
      step("agent.create:lead"),
      step("agent.create:books"),
      step("team.member:lead", false),
      step("agent.create:late"),
    ]);
    expect(runs.map((run) => run.state)).toEqual([
      "pending",
      "pending",
      "skipped",
      "pending",
    ]);
    const after = withRunState(
      withRunState(runs, "agent.create:lead", "done"),
      "agent.create:books",
      "failed",
      "slug_taken",
    );
    expect(after[1]?.error).toBe("slug_taken");
    expect(countRuns(after)).toEqual({ done: 1, failed: 1, skipped: 2 });
  });

  it("reads the new agents off the create steps", () => {
    expect([
      ...newAgentSlugs([step("agent.create:lead"), step("team.member:x")]),
    ]).toEqual(["lead"]);
  });

  it("maps a kernel path to the path the api layer takes", () => {
    expect(stepPath("/api/v1/admin/agents")).toBe("/v1/admin/agents");
    expect(stepPath("/v1/admin/agents")).toBe("/v1/admin/agents");
  });
});

describe("overwriting an existing identity", () => {
  const plan = {
    version: 1,
    summary: "",
    agents: [
      {
        slug: "hr",
        name: "HR",
        capabilities: [],
        available_to_everyone: false,
      },
    ],
    teams: [],
    consultations: [],
    open_points: [],
  } as WorkforcePlan;

  it("confirms and withdraws one field at a time", () => {
    const one = withConfirmedChange(plan, "hr", { field: "personality" }, true);
    const two = withConfirmedChange(one, "hr", { field: "instructions" }, true);
    expect(two.agents[0]?.confirmed_changes).toEqual([
      "personality",
      "instructions",
    ]);
    expect(
      withConfirmedChange(two, "hr", { field: "personality" }, false).agents[0]
        ?.confirmed_changes,
    ).toEqual(["instructions"]);
    expect(plan.agents[0]?.confirmed_changes).toBeUndefined();
  });

  it("confirms the token of what was shown, one per field", () => {
    const seen = { field: "instructions", token: "instructions#aaa" };
    const first = withConfirmedChange(plan, "hr", seen, true);
    expect(first.agents[0]?.confirmed_changes).toEqual(["instructions#aaa"]);
    // Another value for the field has another token and replaces the old one.
    const other = { field: "instructions", token: "instructions#bbb" };
    const second = withConfirmedChange(first, "hr", other, true);
    expect(second.agents[0]?.confirmed_changes).toEqual(["instructions#bbb"]);
    expect(
      withConfirmedChange(second, "hr", other, false).agents[0]
        ?.confirmed_changes,
    ).toEqual([]);
  });

  it("writes a personality as readable text", () => {
    expect(
      proposalText({ axes: { warmth: 80 }, custom_notes: "freundlich" }),
    ).toBe("warmth 80 · freundlich");
    expect(proposalText("Alt")).toBe("Alt");
    expect(proposalText(null)).toBe("");
  });
});

describe("planSystems", () => {
  const capability = {
    id: "odoo",
    name: "Odoo Tools",
    kind: "tool",
    writes: false,
    unavailable: false,
    state: "ready",
  };

  it("lists a system with its agents and nothing more when its parent is ready", () => {
    expect(planSystems(PLAN, [capability])).toEqual([
      { capability, agents: ["books"] },
    ]);
  });

  it("adds the unready package a system works through, held by no agent", () => {
    const needs = {
      ...capability,
      requires: [{ id: "base", name: "Odoo", state: "config_required" }],
    };
    const systems = planSystems(PLAN, [needs]);
    expect(systems.map((system) => system.capability.id)).toEqual([
      "odoo",
      "base",
    ]);
    expect(systems[1]).toMatchObject({
      agents: [],
      requiredBy: ["Odoo Tools"],
      capability: { state: "config_required" },
    });
  });
});

describe("plannedLeadAvailability", () => {
  const named = {
    everyone: false,
    channels: ["teams"],
    principals: ["group:x"],
  };

  it("is what the instance stores for a lead the plan leaves alone", () => {
    expect(plannedLeadAvailability(PLAN, "lead", named)).toEqual(named);
    expect(plannedLeadAvailability(PLAN, "lead", null)).toBeNull();
  });

  it("starts a new lead with nobody", () => {
    expect(plannedLeadAvailability(PLAN, "lead", undefined)).toEqual({
      everyone: false,
      channels: null,
      principals: [],
    });
  });

  it("puts the plan's 'available to everyone' over what is stored", () => {
    const open = {
      ...PLAN,
      agents: PLAN.agents.map((agent) =>
        agent.slug === "lead"
          ? { ...agent, available_to_everyone: true }
          : agent,
      ),
    };
    expect(plannedLeadAvailability(open, "lead", named)).toEqual({
      ...named,
      everyone: true,
    });
    expect(plannedLeadAvailability(open, "lead", undefined)?.everyone).toBe(
      true,
    );
  });
});

describe("membersWithSeveralLeads", () => {
  it("is empty while every member of the plan has one lead", () => {
    expect(membersWithSeveralLeads(PLAN, [])).toEqual([]);
    expect(
      membersWithSeveralLeads(PLAN, [{ lead: "lead", member: "books" }]),
    ).toEqual([]);
  });

  it("names a member with the lead it has and the one the plan adds", () => {
    expect(
      membersWithSeveralLeads(PLAN, [
        { lead: "boss", member: "books" },
        { lead: "boss", member: "other" },
      ]),
    ).toEqual([{ member: "books", leads: ["boss", "lead"] }]);
  });
});
