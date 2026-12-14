import { describe, expect, it } from "vitest";

import type { AdminAgentDto } from "@/lib/core/agents";
import type { AdminBlueprintDto } from "@/lib/core/blueprints";

import { blueprintSections, standardAgents } from "./blueprint-sections";

const agent = (slug: string, blueprint?: string) =>
  ({ id: slug, slug, blueprint }) as unknown as AdminAgentDto;

const blueprint = (id: string, builtIn = false) =>
  ({ id, built_in: builtIn }) as unknown as AdminBlueprintDto;

describe("blueprintSections", () => {
  it("shows the moderator first when the middleware does not report blueprints", () => {
    const sections = blueprintSections(
      [agent("a"), agent("b", "scribe")],
      null,
    );
    expect(sections.map((entry) => entry.id)).toEqual(["moderator", "scribe"]);
    expect(sections[1]?.blueprint).toBeUndefined();
  });

  it("lists registered blueprints without the built-in standard", () => {
    const sections = blueprintSections(
      [agent("f", "moderator"), agent("s")],
      [blueprint("standard", true), blueprint("zeta"), blueprint("moderator")],
    );
    expect(sections.map((entry) => entry.id)).toEqual(["moderator", "zeta"]);
    expect(sections[0]?.agents.map((entry) => entry.slug)).toEqual(["f"]);
  });

  it("keeps an blueprint nobody delivers while agents of it exist", () => {
    const sections = blueprintSections([agent("o", "orphan")], []);
    expect(sections).toEqual([
      { id: "orphan", blueprint: undefined, agents: [agent("o", "orphan")] },
    ]);
  });
});

describe("standardAgents", () => {
  it("drops every other blueprint", () => {
    expect(
      standardAgents([
        agent("a"),
        agent("b", "standard"),
        agent("c", "moderator"),
      ]).map((entry) => entry.slug),
    ).toEqual(["a", "b"]);
  });
});
