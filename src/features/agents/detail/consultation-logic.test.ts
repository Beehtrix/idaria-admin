import { describe, expect, it } from "vitest";

import type { AdminAgentDto } from "@/lib/core/agents";
import type { ConsultationGrantDto } from "@/lib/core/consultation";

import {
  clampCalls,
  effectiveLevel,
  grantTargets,
  offeredCapabilities,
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
