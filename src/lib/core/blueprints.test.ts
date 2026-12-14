import { describe, expect, it } from "vitest";

import {
  blueprintText,
  parseAdminBlueprints,
  parsePluginBlueprint,
} from "./blueprints";

/**
 * #2088 — blueprints as the idaria Admin reads them: the descriptor of an
 * install refusal and the list of `GET /v1/admin/blueprints`. Both arrive
 * untyped, so both are parsed defensively.
 */
describe("blueprints", () => {
  it("picks the text in the administrator language, else the other one", () => {
    const text = { en: "Moderators", de: "Moderatoren" };
    expect(blueprintText(text, "de")).toBe("Moderatoren");
    expect(blueprintText(text, "de-AT")).toBe("Moderatoren");
    expect(blueprintText(text, "en")).toBe("Moderators");
    expect(blueprintText({ en: "Coach" }, "de")).toBe("Coach");
    expect(blueprintText({ de: "Coach" }, "en")).toBe("Coach");
    expect(blueprintText("As written", "de")).toBe("As written");
    expect(blueprintText("  ", "de")).toBeUndefined();
    expect(blueprintText(null, "de")).toBeUndefined();
    expect(blueprintText(undefined, "en")).toBeUndefined();
  });

  it("reads the descriptor of an install refusal and tolerates what is missing", () => {
    expect(
      parsePluginBlueprint({
        id: "moderator",
        omits: ["memory", "plugin_grant"],
        adds: ["agent_turn"],
        requires: ["own_bot"],
        noun: "a moderator",
        label: { en: "Moderator", de: "Moderator" },
        description: "Moderates.",
        roleContract: "not shown",
      }),
    ).toEqual({
      id: "moderator",
      omits: ["memory", "plugin_grant"],
      adds: ["agent_turn"],
      requires: ["own_bot"],
      noun: "a moderator",
      label: { en: "Moderator", de: "Moderator" },
      description: "Moderates.",
    });
    expect(parsePluginBlueprint({ id: "coach", omits: "memory" })).toEqual({
      id: "coach",
      omits: [],
      adds: [],
      requires: [],
    });
    expect(parsePluginBlueprint(null)).toBeNull();
    expect(parsePluginBlueprint({ omits: [] })).toBeNull();
  });

  it("reads the blueprint list and drops rows it cannot use", () => {
    const list = parseAdminBlueprints({
      blueprints: [
        {
          id: "standard",
          source: "kernel",
          built_in: true,
          omits: [],
          adds: [],
          requires: [],
          plugin: null,
          agent_count: 12,
        },
        {
          id: "moderator",
          source: "@idaria/agent-facilitator",
          built_in: false,
          label: { en: "Moderator" },
          label_plural: { en: "Moderators", de: "Moderatoren" },
          description: null,
          omits: ["memory"],
          adds: ["agent_turn"],
          requires: [],
          plugin: { id: "@idaria/agent-facilitator", status: "active" },
          agent_count: 1,
        },
        { source: "kernel" },
        "nonsense",
      ],
    });
    expect(list.map((a) => a.id)).toEqual(["standard", "moderator"]);
    expect(list[0]).toMatchObject({
      built_in: true,
      plugin: null,
      agent_count: 12,
      label: null,
    });
    expect(list[1]).toMatchObject({
      plugin: { id: "@idaria/agent-facilitator", status: "active" },
      label_plural: { en: "Moderators", de: "Moderatoren" },
    });
    expect(parseAdminBlueprints({})).toEqual([]);
    expect(parseAdminBlueprints(null)).toEqual([]);
  });
});
