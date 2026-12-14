import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/core/api";

import {
  accessKind,
  broadReachRefusalOf,
  exposureLabels,
  grantLabel,
  isKernelGrant,
  isTeamReach,
} from "./broad-reach-refusal";

const refusal = (body: Record<string, unknown>) =>
  new ApiError(
    409,
    "PUT failed: 409",
    JSON.stringify({ error: "broad_reach_confirmation_required", ...body }),
  );

describe("broadReachRefusalOf", () => {
  it("tells a default-agent designation from a grant", () => {
    expect(
      broadReachRefusalOf(refusal({ change: "default_agent", slug: "mira" }))
        ?.change,
    ).toBe("default_agent");
    expect(
      broadReachRefusalOf(refusal({ change: "grant", slug: "mira" }))?.change,
    ).toBe("grant");
    expect(broadReachRefusalOf(refusal({ slug: "mira" }))?.change).toBe(
      "grant",
    );
  });

  it("reads the entry a default-agent check binds (ADR-0410)", () => {
    expect(
      broadReachRefusalOf(
        refusal({
          change: "default_agent",
          slug: "mira",
          target: { principal: null, channel_type: "teams" },
        }),
      )?.target,
    ).toEqual({ principal: null, channelType: "teams" });
    expect(
      broadReachRefusalOf(
        refusal({ change: "grant", slug: "mira", target: { principal: "x" } }),
      )?.target,
    ).toBeUndefined();
  });

  it("reads the reach", () => {
    expect(
      broadReachRefusalOf(
        refusal({
          slug: "mira",
          reach: {
            connected_systems: 2,
            systems: [{ name: "Odoo" }, { name: "Jira" }, { other: 1 }],
          },
        }),
      ),
    ).toEqual({
      slug: "mira",
      change: "grant",
      connectedSystems: 2,
      systems: ["Odoo", "Jira"],
      systemAccess: [{ name: "Odoo" }, { name: "Jira" }],
      capabilities: [],
      leads: [],
      exposed: [],
      checks: [
        {
          slug: "mira",
          change: "grant",
          connectedSystems: 2,
          systems: ["Odoo", "Jira"],
          systemAccess: [{ name: "Odoo" }, { name: "Jira" }],
          capabilities: [],
          leads: [],
          exposed: [],
        },
      ],
      stale: false,
    });
  });

  it("reads what a team opens to everyone, member by member", () => {
    const read = broadReachRefusalOf(
      refusal({
        change: "team_member",
        slug: "buchhalter",
        lead: "geschaeftsfuehrung",
        members: ["buchhalter"],
        exposed: [
          {
            member: "buchhalter",
            grants: ["plugin:@idaria/agent-odoo-accounting"],
            systems: [{ key: "odoo", name: "Odoo" }],
          },
          { grants: ["x"] },
        ],
      }),
    );
    expect(read?.change).toBe("team_member");
    expect(read?.leads).toEqual(["geschaeftsfuehrung"]);
    expect(read?.exposed).toEqual([
      {
        member: "buchhalter",
        grants: ["plugin:@idaria/agent-odoo-accounting"],
        systems: ["Odoo"],
        systemAccess: [{ name: "Odoo" }],
      },
    ]);
    expect(read && isTeamReach(read)).toBe(true);
  });

  it("reads the leads of a grant to a team member", () => {
    const read = broadReachRefusalOf(
      refusal({
        change: "member_grant",
        slug: "buchhalter",
        leads: ["geschaeftsfuehrung", "frieda"],
        exposed: [{ member: "buchhalter", grants: ["plugin:p"], systems: [] }],
      }),
    );
    expect(read?.leads).toEqual(["geschaeftsfuehrung", "frieda"]);
    expect(read?.exposed[0]?.systems).toEqual([]);
    const grant = broadReachRefusalOf(refusal({ change: "grant", slug: "m" }));
    expect(grant && isTeamReach(grant)).toBe(false);
  });

  it("ignores every other error", () => {
    expect(
      broadReachRefusalOf(
        new ApiError(409, "x", JSON.stringify({ error: "config_validation" })),
      ),
    ).toBeNull();
    expect(broadReachRefusalOf(new Error("boom"))).toBeNull();
  });
});

describe("grantLabel", () => {
  const names = new Map([["kernel:routines", "Routines"]]);

  it("names a plugin grant by the plugin's name", () => {
    expect(grantLabel("plugin:kernel:routines", names)).toBe("Routines");
  });

  it("keeps what it does not know", () => {
    expect(grantLabel("plugin:@acme/unknown", names)).toBe(
      "plugin:@acme/unknown",
    );
    expect(grantLabel("mcp:server/tool", names)).toBe("mcp:server/tool");
  });
});

describe("every check of a refusal", () => {
  it("is one check on a kernel that names one", () => {
    const read = broadReachRefusalOf(refusal({ change: "grant", slug: "m" }));
    expect(read?.checks.map((check) => check.change)).toEqual(["grant"]);
  });

  it("reads all checks the kernel lists, in its order", () => {
    const grant = {
      change: "grant",
      slug: "buchhalter",
      reach: { connected_systems: 8, systems: [{ name: "Odoo" }] },
    };
    const member = {
      change: "member_grant",
      slug: "buchhalter",
      leads: ["geschaeftsfuehrung"],
      exposed: [{ member: "buchhalter", grants: ["plugin:p"], systems: [] }],
    };
    const read = broadReachRefusalOf(
      refusal({ ...grant, changes: [grant, member, "noise"] }),
    );
    expect(read?.change).toBe("grant");
    expect(read?.checks.map((check) => check.change)).toEqual([
      "grant",
      "member_grant",
    ]);
    expect(read?.checks[0]?.connectedSystems).toBe(8);
    expect(read?.checks[1]?.leads).toEqual(["geschaeftsfuehrung"]);
  });
});

describe("the token of a refusal", () => {
  it("is read as it is, with the mark of a state that changed", () => {
    const read = broadReachRefusalOf(
      refusal({ change: "grant", slug: "m", confirmToken: "t-1" }),
    );
    expect(read?.confirmToken).toBe("t-1");
    expect(read?.stale).toBe(false);
    const again = broadReachRefusalOf(
      refusal({
        change: "grant",
        slug: "m",
        confirmToken: "t-2",
        staleConfirmation: true,
      }),
    );
    expect(again?.confirmToken).toBe("t-2");
    expect(again?.stale).toBe(true);
  });

  it("is absent on a kernel that sends none", () => {
    const read = broadReachRefusalOf(refusal({ change: "grant", slug: "m" }));
    expect(read?.confirmToken).toBeUndefined();
  });
});

describe("#2423 kernel capabilities in a refusal", () => {
  it("reads the kernel capabilities of the reach; none on an older middleware", () => {
    const withCaps = broadReachRefusalOf(
      refusal({
        slug: "mira",
        reach: {
          connected_systems: 2,
          systems: [{ name: "Odoo" }],
          kernel_capabilities: [{ id: "kernel:sandbox", name: "Code sandbox" }],
        },
      }),
    );
    expect(withCaps?.capabilities).toEqual(["Code sandbox"]);
    expect(
      broadReachRefusalOf(refusal({ slug: "mira", reach: {} }))?.capabilities,
    ).toEqual([]);
  });

  it("names a member's kernel grants next to its systems", () => {
    const names = new Map([["kernel:sandbox", "Code sandbox"]]);
    expect(isKernelGrant("plugin:kernel:sandbox")).toBe(true);
    expect(isKernelGrant("plugin:@idaria/odoo")).toBe(false);
    expect(
      exposureLabels(
        {
          member: "hr",
          grants: ["plugin:@idaria/odoo", "plugin:kernel:sandbox"],
          systems: ["Odoo"],
          systemAccess: [{ name: "Odoo", read: true, write: false }],
        },
        names,
      ),
    ).toEqual(["Odoo", "Code sandbox"]);
    expect(
      exposureLabels(
        {
          member: "hr",
          grants: ["mcp:s1/search"],
          systems: [],
          systemAccess: [],
        },
        names,
      ),
    ).toEqual(["mcp:s1/search"]);
  });
});

describe("ADR-0401 read and write in the confirmation", () => {
  it("reads what each system is reached for, also per exposed member", () => {
    const parsed = broadReachRefusalOf(
      refusal({
        slug: "hr",
        change: "member_grant",
        reach: {
          connected_systems: 2,
          systems: [{ name: "Odoo", read: true, write: true }],
        },
        exposed: [
          {
            member: "hr",
            grants: ["plugin:@idaria/jira"],
            systems: [
              {
                key: "plugin:@idaria/jira",
                name: "Jira",
                read: true,
                write: false,
              },
            ],
          },
        ],
      }),
    );
    expect(parsed?.systemAccess).toEqual([
      { name: "Odoo", read: true, write: true },
    ]);
    expect(parsed?.exposed[0]?.systemAccess).toEqual([
      { name: "Jira", read: true, write: false },
    ]);
    expect(accessKind({ name: "Odoo", read: true, write: true })).toBe(
      "writes",
    );
    expect(accessKind({ name: "Jira", read: true, write: false })).toBe(
      "reads",
    );
    expect(accessKind({ name: "Old" })).toBe("unknown");
  });
});
