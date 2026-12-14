import { describe, expect, it } from "vitest";

import {
  availabilityStanding,
  broadAvailability,
  leadReach,
  reachTotal,
} from "./canvas-availability";
import type { AgentAccess } from "./canvas-model";

const access = (who: AgentAccess["who"]): AgentAccess => ({
  who,
  named: who === "named" ? 2 : 0,
  channels: null,
});

describe("availabilityStanding", () => {
  it("says direct when people may use the agent themselves", () => {
    expect(availabilityStanding(access("everyone"), [])).toBe("direct");
    expect(
      availabilityStanding(access("named"), [
        { access: access("nobody"), asking: "team" },
      ]),
    ).toBe("direct");
  });

  it("names the lead for a member nobody may use directly", () => {
    const lead = { access: access("named"), asking: "team" as const };
    expect(availabilityStanding(access("nobody"), [lead])).toBe("via_lead");
    expect(
      availabilityStanding(access("nobody"), [{ ...lead, asking: "grant" }]),
    ).toBe("via_lead");
  });

  it("does not refuse while the kernel has not answered", () => {
    const lead = { access: access("everyone"), asking: null };
    expect(availabilityStanding(access("nobody"), [lead])).toBe("via_lead");
    expect(
      availabilityStanding(access("nobody"), [{ ...lead, asking: "unknown" }]),
    ).toBe("via_lead");
  });

  it("says why the lead does not pass questions on", () => {
    expect(
      availabilityStanding(access("nobody"), [
        { access: access("nobody"), asking: "team" },
      ]),
    ).toBe("lead_unused");
    expect(
      availabilityStanding(access("nobody"), [
        { access: access("everyone"), asking: "default_lead" },
      ]),
    ).toBe("lead_cannot_ask");
    expect(
      leadReach({ access: access("named"), asking: "member_not_active" }),
    ).toBe("lead_cannot_ask");
  });

  it("is reached as soon as one of several leads passes questions on", () => {
    const blocked = { access: access("nobody"), asking: "team" as const };
    const open = { access: access("named"), asking: "team" as const };
    expect(availabilityStanding(access("nobody"), [blocked, open])).toBe(
      "via_lead",
    );
    expect(
      availabilityStanding(access("nobody"), [
        blocked,
        { access: access("everyone"), asking: "blueprint" },
      ]),
    ).toBe("lead_cannot_ask");
    expect(availabilityStanding(access("nobody"), [blocked, blocked])).toBe(
      "lead_unused",
    );
  });

  it("keeps nobody for an agent without a team", () => {
    expect(availabilityStanding(access("nobody"), [])).toBe("nobody");
  });

  it("does not guess where no availability is reported", () => {
    expect(availabilityStanding(access(null), [])).toBe("unreported");
  });
});

describe("broadAvailability", () => {
  const availability = (
    everyone: boolean,
    channels: string[] | null,
    principals: string[] = [],
  ) => ({ everyone, channels, principals });

  it("names everyone and every channel", () => {
    expect(broadAvailability(availability(true, null))).toBe(
      "everyone_all_channels",
    );
    expect(broadAvailability(availability(true, ["teams"]))).toBe("everyone");
    expect(broadAvailability(availability(false, null, ["group:lead"]))).toBe(
      "all_channels",
    );
  });

  it("is quiet for named people in named channels", () => {
    expect(
      broadAvailability(availability(false, ["teams"], ["user:1"])),
    ).toBeNull();
  });

  it("is quiet where nobody is reached at all", () => {
    expect(broadAvailability(availability(false, null))).toBeNull();
    expect(broadAvailability(availability(true, []))).toBeNull();
  });
});

describe("reachTotal", () => {
  const way = (
    everyone: boolean,
    principals: string[],
    channels: string[] | null = null,
  ) => ({ everyone, principals, channels });

  it("names every person and role once, over all ways", () => {
    expect(
      reachTotal([
        way(false, ["user:a", "group:x"]),
        way(false, ["user:b", "user:a"], ["teams"]),
      ]),
    ).toEqual({ everyone: false, principals: ["user:a", "group:x", "user:b"] });
  });

  it("says everyone as soon as one way is open to all", () => {
    expect(reachTotal([way(false, ["user:a"]), way(true, [])]).everyone).toBe(
      true,
    );
  });

  it("adds nothing for a way that reaches nobody", () => {
    expect(
      reachTotal([
        way(false, []),
        way(true, [], []),
        way(false, ["user:a"], []),
      ]),
    ).toEqual({ everyone: false, principals: [] });
  });
});
