import { describe, expect, it } from "vitest";

import { stepAgents } from "./use-catalogs";

const CATALOG = [
  { slug: "support", name: "Support" },
  { slug: "moderator", name: "Moderator" },
  { slug: "", name: "broken" },
];

describe("stepAgents", () => {
  it("drops moderators and entries without slug", () => {
    expect(
      stepAgents(CATALOG, [
        { slug: "support" },
        { slug: "moderator", blueprint: "moderator" },
      ]).map((agent) => agent.slug),
    ).toEqual(["support"]);
  });
  it("keeps every agent when the administrator list is missing", () => {
    expect(stepAgents(CATALOG, undefined).map((agent) => agent.slug)).toEqual([
      "support",
      "moderator",
    ]);
  });
});
