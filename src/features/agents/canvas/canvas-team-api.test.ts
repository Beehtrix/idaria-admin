import { describe, expect, it } from "vitest";

import type { AdminAgentDto } from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

import {
  leadOf,
  leadsOf,
  membersOf,
  parseTeamErrorCode,
  supportsManyLeads,
  supportsTeams,
  teamAsking,
  type TeamConsultationDto,
  teamRefusal,
  type TeamRelation,
  teamsOfAgents,
} from "./canvas-team-api";

const agent = (slug: string, patch: Record<string, unknown> = {}) =>
  ({ slug, name: slug, ...patch }) as unknown as AdminAgentDto;

const TEAMS: TeamRelation[] = [
  { lead: "top", member: "mid" },
  { lead: "mid", member: "leaf" },
];

describe("leadOf", () => {
  it("names the lead of a member, and none for a root", () => {
    expect(leadOf("leaf", TEAMS)).toBe("mid");
    expect(leadOf("top", TEAMS)).toBeNull();
  });
});

describe("teamRefusal", () => {
  it("lets an agent without a team join one", () => {
    expect(teamRefusal(agent("top"), agent("new"), TEAMS)).toBeNull();
    expect(teamRefusal(agent("leaf"), agent("new"), TEAMS)).toBeNull();
  });

  it("lets a member move to another lead", () => {
    expect(teamRefusal(agent("top"), agent("leaf"), TEAMS)).toBeNull();
  });

  it("refuses an agent in its own team and a pair that already is one", () => {
    expect(teamRefusal(agent("top"), agent("top"), TEAMS)).toBe("self");
    expect(teamRefusal(agent("top"), agent("mid"), TEAMS)).toBe("same");
  });

  it("refuses a circle, also over several levels", () => {
    expect(teamRefusal(agent("mid"), agent("top"), TEAMS)).toBe("cycle");
    expect(teamRefusal(agent("leaf"), agent("top"), TEAMS)).toBe("cycle");
  });

  it("refuses a moderator on either end", () => {
    const moderator = agent("round", { blueprint: "moderator" });
    expect(teamRefusal(moderator, agent("new"), TEAMS)).toBe("moderator");
    expect(teamRefusal(agent("top"), moderator, TEAMS)).toBe("moderator");
  });

  it("says nothing while an end is still open", () => {
    expect(teamRefusal(undefined, agent("new"), TEAMS)).toBeNull();
    expect(teamRefusal(agent("top"), undefined, TEAMS)).toBeNull();
  });

  it("does not loop on relations that already form a circle", () => {
    const circle = [
      { lead: "a", member: "b" },
      { lead: "b", member: "a" },
    ];
    expect(teamRefusal(agent("a"), agent("c"), circle)).toBeNull();
  });
});

describe("parseTeamErrorCode", () => {
  const refusal = (error: string) =>
    new ApiError(409, "refused", JSON.stringify({ error }));

  it("names the kernel's refusals", () => {
    expect(parseTeamErrorCode(refusal("team_cycle"))).toBe("team_cycle");
    expect(parseTeamErrorCode(refusal("team_member_has_lead"))).toBe(
      "team_member_has_lead",
    );
    expect(parseTeamErrorCode(refusal("config_revision_conflict"))).toBe(
      "config_revision_conflict",
    );
  });

  it("leaves everything else to the general error text", () => {
    expect(parseTeamErrorCode(refusal("something_new"))).toBeNull();
    expect(parseTeamErrorCode(new ApiError(500, "x", "not json"))).toBeNull();
    expect(parseTeamErrorCode(new Error("offline"))).toBeNull();
  });
});

describe("teamAsking", () => {
  const team = (consultation?: TeamConsultationDto) => ({
    slug: "top",
    revision: 1,
    lead: null,
    members: [{ slug: "mid", name: "mid", consultation }],
  });
  const asking = (
    consultation: TeamConsultationDto | undefined,
    leadIsDefault = false,
  ) => teamAsking(team(consultation), "mid", leadIsDefault);

  it("follows a kernel that reports the reason", () => {
    expect(asking({ ready: true, by: "team", reason: null })).toBe("team");
    expect(
      asking({ ready: true, by: "grant", reason: "lead_is_default_agent" }),
    ).toBe("grant");
    expect(
      asking({ ready: false, by: null, reason: "lead_is_default_agent" }),
    ).toBe("default_lead");
    expect(asking({ ready: false, by: null, reason: "lead_not_active" })).toBe(
      "lead_not_active",
    );
    expect(
      asking({ ready: false, by: null, reason: "member_not_active" }),
    ).toBe("member_not_active");
    expect(asking({ ready: false, by: null, reason: "blueprint" })).toBe(
      "blueprint",
    );
  });

  it("does not overrule that kernel with what the list says", () => {
    expect(asking({ ready: true, by: "team", reason: null }, true)).toBe(
      "team",
    );
    expect(
      asking(
        { ready: true, by: "grant", reason: "lead_is_default_agent" },
        true,
      ),
    ).toBe("grant");
  });

  it("names no reason it does not know", () => {
    expect(asking({ ready: false, by: null, reason: "later_rule" })).toBe(
      "not_ready",
    );
    expect(asking({ ready: false, by: null, reason: null })).toBe("not_ready");
    expect(asking({ ready: true, by: "later_way", reason: null })).toBe(
      "not_ready",
    );
  });

  it("reads a kernel without the reason as before", () => {
    expect(asking({ ready: true, by: "team" })).toBe("team");
    expect(asking({ ready: false, by: "team" })).toBe("not_ready");
    expect(asking({ ready: true, by: null })).toBe("not_ready");
    expect(asking({ ready: true, by: "grant" })).toBe("not_ready");
  });

  it("names the default agent as lead where the kernel does not", () => {
    expect(asking({ ready: true, by: "team" }, true)).toBe("default_lead");
    expect(asking(undefined, true)).toBe("default_lead");
    expect(teamAsking(undefined, "mid", true)).toBe("default_lead");
  });

  it("does not guess while nothing is reported", () => {
    expect(teamAsking(undefined, "mid", false)).toBe("unknown");
    expect(asking(undefined)).toBe("unknown");
    expect(asking({ reason: null })).toBe("unknown");
    expect(
      teamAsking(
        team({ ready: true, by: "team", reason: null }),
        "leaf",
        false,
      ),
    ).toBe("unknown");
  });
});

describe("several leads", () => {
  const MANY: TeamRelation[] = [
    { lead: "top", member: "mid" },
    { lead: "side", member: "mid" },
    { lead: "mid", member: "leaf" },
  ];

  it("names every lead, the one the agent stands under first", () => {
    expect(leadsOf("mid", MANY)).toEqual(["top", "side"]);
    expect(leadOf("mid", MANY)).toBe("top");
    expect(leadsOf("top", MANY)).toEqual([]);
    expect(membersOf("mid", MANY)).toEqual(["leaf"]);
  });

  it("lets an agent take a further lead and refuses the one it has", () => {
    expect(teamRefusal(agent("other"), agent("mid"), MANY)).toBeNull();
    expect(teamRefusal(agent("side"), agent("mid"), MANY)).toBe("same");
  });

  it("refuses a circle over any of the leads", () => {
    expect(teamRefusal(agent("leaf"), agent("side"), MANY)).toBe("cycle");
    expect(teamRefusal(agent("mid"), agent("side"), MANY)).toBe("cycle");
  });
});

describe("teamsOfAgents", () => {
  it("reads every lead a newer kernel reports, the first one first", () => {
    const agents = [
      agent("side", { team: { lead: null, leads: [], members: ["mid"] } }),
      agent("top", { team: { lead: null, leads: [], members: ["mid"] } }),
      agent("mid", {
        team: { lead: "top", leads: ["top", "side"], members: [] },
      }),
    ];
    expect(teamsOfAgents(agents)).toEqual([
      { lead: "top", member: "mid" },
      { lead: "side", member: "mid" },
    ]);
    expect(supportsManyLeads(agents)).toBe(true);
  });

  it("reads the one lead of an older kernel", () => {
    const agents = [
      agent("top", { team: { lead: null, members: ["mid"] } }),
      agent("mid", { team: { lead: "top", members: [] } }),
    ];
    expect(teamsOfAgents(agents)).toEqual([{ lead: "top", member: "mid" }]);
    expect(supportsManyLeads(agents)).toBe(false);
  });

  it("draws no team where the kernel reports none", () => {
    expect(teamsOfAgents([agent("top"), agent("mid")])).toEqual([]);
    expect(supportsManyLeads([agent("top")])).toBe(false);
  });

  it("knows teams only where the kernel reports them", () => {
    expect(supportsTeams([agent("top"), agent("mid")])).toBe(false);
    expect(
      supportsTeams([agent("top", { team: { lead: null, members: [] } })]),
    ).toBe(true);
  });

  it("drops an agent named as its own lead and broken entries", () => {
    const agents = [
      agent("top", { team: { leads: ["top", 7, ""], members: [null, "mid"] } }),
    ];
    expect(teamsOfAgents(agents)).toEqual([{ lead: "top", member: "mid" }]);
  });
});
