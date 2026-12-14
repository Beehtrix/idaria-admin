import { describe, expect, it } from "vitest";

import { NEW_AGENT_AVAILABILITY } from "@/lib/core/agent-availability";

import {
  addPrincipal,
  parseChannelList,
  sameAvailability,
} from "./availability-logic";

describe("availability logic", () => {
  it("splits, trims and dedupes a channel list", () => {
    expect(parseChannelList(" teams, web,teams ,, ")).toEqual(["teams", "web"]);
  });

  it("accepts user: and role: principals only", () => {
    expect(addPrincipal(NEW_AGENT_AVAILABILITY, "mara").ok).toBe(false);
    const added = addPrincipal(NEW_AGENT_AVAILABILITY, " group:hr ");
    expect(added).toEqual({
      ok: true,
      next: { ...NEW_AGENT_AVAILABILITY, principals: ["group:hr"] },
    });
  });

  it("keeps the value when a principal is already listed", () => {
    const value = { ...NEW_AGENT_AVAILABILITY, principals: ["user:1"] };
    const result = addPrincipal(value, "user:1");
    expect(result.ok && result.next).toBe(value);
  });

  it("compares regardless of order", () => {
    expect(
      sameAvailability(
        { everyone: false, channels: ["web", "teams"], principals: ["a", "b"] },
        { everyone: false, channels: ["teams", "web"], principals: ["b", "a"] },
      ),
    ).toBe(true);
    expect(
      sameAvailability(
        { everyone: false, channels: null, principals: [] },
        { everyone: false, channels: [], principals: [] },
      ),
    ).toBe(false);
  });
});
