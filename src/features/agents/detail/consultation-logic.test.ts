import { describe, expect, it } from "vitest";

import type { AdminAgentDto } from "@/lib/core/agents";
import type { ConsultationGrantDto } from "@/lib/core/consultation";

import type { AgentTeamDto } from "../canvas/canvas-team-api";
import {
  clampCalls,
  effectiveLevel,
  grantRowTeamAsking,
  grantTargets,
  offeredCapabilities,
  teamConsultedBy,
  teamConsults,
  teamLeads,
  teamPermitsAny,
  teamView,
} from "./consultation-logic";

function agent(
  slug: string,
  plugins: [string, boolean][],
  extra: Partial<AdminAgentDto> = {},
): AdminAgentDto {
  return {
    slug,
    status: "enabled",
    plugins: plugins.map(([id, enabled]) => ({ id, enabled, config: {} })),
    ...extra,
  } as AdminAgentDto;
}

describe("consultation logic", () => {
  it("reads a disclosure level in the runtime's order", () => {
    expect(effectiveLevel({}, "context")).toBe("none");
    expect(effectiveLevel({ default: "aggregate" }, "context")).toBe(
      "aggregate",
    );
    expect(
      effectiveLevel({ context: "full", default: "none" }, "context"),
    ).toBe("full");
  });

  it("clamps call budgets", () => {
    expect(clampCalls("0", 10, 2)).toBe(1);
    expect(clampCalls("99", 10, 2)).toBe(10);
    expect(clampCalls("x", 10, 2)).toBe(2);
  });

  it("offers only shared enabled plugins and keeps stale stored ones", () => {
    const self = agent("a", [
      ["odoo", true],
      ["crm", true],
      ["hr", false],
    ]);
    const other = agent("b", [
      ["odoo", true],
      ["hr", true],
    ]);
    expect(offeredCapabilities(self, other, ["crm", "odoo"])).toEqual({
      shared: ["odoo"],
      stale: ["crm"],
    });
  });

  it("never offers self, disabled, moderators or granted agents", () => {
    const list = [
      agent("a", []),
      agent("b", []),
      agent("c", [], { status: "disabled" }),
      agent("d", [], { blueprint: "moderator" }),
      agent("e", []),
    ];
    const consults = [{ to: "e" }] as ConsultationGrantDto[];
    expect(grantTargets(list, "a", consults).map((x) => x.slug)).toEqual(["b"]);
  });
});

describe("consultations that come with a team", () => {
  const viaTeam = { ready: true, by: "team", reason: null };
  const team = (over: Partial<AgentTeamDto>): AgentTeamDto => ({
    slug: "lea",
    revision: 1,
    lead: null,
    members: [],
    ...over,
  });
  const grant = (from: string, to: string) =>
    ({ from, to }) as ConsultationGrantDto;

  it("lists the members a lead asks without a grant, with the kernel's verdict", () => {
    const own = team({
      members: [
        { slug: "karen", name: "Karen", consultation: viaTeam },
        {
          slug: "off",
          name: "Off",
          consultation: { ready: false, by: null, reason: "member_not_active" },
        },
      ],
    });
    expect(teamConsults(own, [], false)).toEqual([
      { slug: "karen", name: "Karen", asking: "team" },
      { slug: "off", name: "Off", asking: "member_not_active" },
    ]);
  });

  it("leaves a member with a grant row of its own to that row", () => {
    const own = team({
      members: [{ slug: "karen", name: "Karen", consultation: viaTeam }],
    });
    expect(teamConsults(own, [grant("lea", "karen")], false)).toEqual([]);
    expect(teamConsults(null, [], false)).toEqual([]);
  });

  it("reads the leads of an agent from a kernel with one or several", () => {
    const lea = { slug: "lea", name: "Lea" };
    expect(
      teamLeads(
        team({ lead: lea, leads: [lea, { slug: "max", name: "Max" }] }),
      ),
    ).toEqual([lea, { slug: "max", name: "Max" }]);
    expect(teamLeads(team({ lead: lea }))).toEqual([lea]);
    expect(teamLeads(undefined)).toEqual([]);
  });

  it("lists the leads that ask a member over their team", () => {
    const leaTeam = team({
      members: [{ slug: "karen", name: "Karen", consultation: viaTeam }],
    });
    const rows = teamConsultedBy(
      "karen",
      [
        { lead: { slug: "lea", name: "Lea", isDefault: false }, team: leaTeam },
        // Its team could not be read: nothing is claimed.
        { lead: { slug: "max", name: "Max", isDefault: false }, team: null },
      ],
      [],
    );
    expect(rows).toEqual([
      { slug: "lea", name: "Lea", asking: "team" },
      { slug: "max", name: "Max", asking: "unknown" },
    ]);
    expect(
      teamConsultedBy(
        "karen",
        [
          {
            lead: { slug: "lea", name: "Lea", isDefault: false },
            team: leaTeam,
          },
        ],
        [grant("lea", "karen")],
      ),
    ).toEqual([]);
  });

  it("names the default agent as lead for a kernel that sends no reason", () => {
    const old = team({
      members: [
        {
          slug: "karen",
          name: "Karen",
          consultation: { ready: true, by: "team" },
        },
      ],
    });
    expect(teamConsults(old, [], true)).toEqual([
      { slug: "karen", name: "Karen", asking: "default_lead" },
    ]);
    expect(teamConsults(old, [], false)[0]?.asking).toBe("team");
  });

  it("claims the team's permission only where a verdict gives it", () => {
    const lea = { slug: "lea", name: "Lea", isDefault: false };
    const allowed = team({
      members: [{ slug: "karen", name: "Karen", consultation: viaTeam }],
    });
    const denied = team({
      members: [
        {
          slug: "karen",
          name: "Karen",
          consultation: {
            ready: true,
            by: "grant",
            reason: "lead_is_default_agent",
          },
        },
      ],
    });
    expect(teamPermitsAny("lea", allowed, false, [])).toBe(true);
    expect(teamPermitsAny("lea", denied, true, [])).toBe(false);
    expect(
      teamPermitsAny("karen", team({}), false, [{ lead: lea, team: allowed }]),
    ).toBe(true);
    expect(
      teamPermitsAny("karen", team({}), false, [{ lead: lea, team: null }]),
    ).toBe(false);
  });

  it("calls teams unsupported only once the agent list said so", () => {
    const base = {
      agentsFailed: false,
      teamsLoaded: false,
      teamsLoading: false,
      teamsFailed: false,
    };
    const withTeam = [
      agent("a", [], {
        team: { lead: null, members: [] },
      } as Partial<AdminAgentDto>),
    ];
    expect(teamView({ ...base, agents: undefined })).toBe("loading");
    expect(teamView({ ...base, agents: undefined, agentsFailed: true })).toBe(
      "unavailable",
    );
    expect(teamView({ ...base, agents: [agent("a", [])] })).toBe("unsupported");
    expect(teamView({ ...base, agents: withTeam })).toBe("loading");
    expect(teamView({ ...base, agents: withTeam, teamsFailed: true })).toBe(
      "unavailable",
    );
    expect(teamView({ ...base, agents: withTeam, teamsLoaded: true })).toBe(
      "ready",
    );
  });

  it("waits for a team read that is under way, cached answer or not", () => {
    const agents = [
      agent("a", [], {
        team: { lead: null, members: [] },
      } as Partial<AdminAgentDto>),
    ];
    const cached = {
      agents,
      agentsFailed: false,
      teamsLoaded: true,
      teamsFailed: false,
    };
    expect(teamView({ ...cached, teamsLoading: true })).toBe("loading");
    expect(teamView({ ...cached, teamsLoading: false })).toBe("ready");
  });

  it("tells a grant row what the team says about its member", () => {
    const own = team({
      members: [
        { slug: "karen", name: "Karen", consultation: viaTeam },
        {
          slug: "off",
          name: "Off",
          consultation: { ready: false, by: null, reason: "member_not_active" },
        },
        { slug: "new", name: "New" },
      ],
    });
    expect(grantRowTeamAsking(own, "karen", false)).toBe("team");
    expect(grantRowTeamAsking(own, "off", false)).toBe("member_not_active");
    expect(grantRowTeamAsking(own, "new", false)).toBeNull();
    // Not a member: the default agent's own grants say nothing about a team.
    expect(grantRowTeamAsking(own, "else", true)).toBeNull();
    expect(grantRowTeamAsking(null, "karen", false)).toBeNull();
  });
});
