import { describe, expect, it } from "vitest";

import { hydrateGraph, serializeGraph } from "./graph";
import { readTransitionLabel } from "./run-model";

const GRAPH = {
  entryStepId: "a",
  steps: [
    { id: "a", kind: "action", actionId: "pleo.read" },
    { id: "b", kind: "action", actionId: "pleo.summary" },
  ],
  transitions: [
    {
      id: "t1",
      source: "a",
      target: "b",
      guard: { "==": [{ var: "ctx.weekday" }, 1] },
      label: { de: "nur montags", en: "Mondays only" },
    },
  ],
};

describe("transition display label (ADR 0417)", () => {
  it("keeps the label through hydrate and save", () => {
    const graph = hydrateGraph(GRAPH);
    expect(graph).not.toBeNull();
    const edge = graph!.edges[0]!;
    expect(edge.extra).toEqual({ label: GRAPH.transitions[0]!.label });
    const saved = serializeGraph(
      graph!.steps,
      graph!.edges,
      graph!.trigger,
    ) as {
      transitions: Record<string, unknown>[];
    };
    expect(saved.transitions[0]).toMatchObject({
      id: "t1",
      label: GRAPH.transitions[0]!.label,
      guard: GRAPH.transitions[0]!.guard,
    });
  });

  it("reads the label in the locale, falling back to English", () => {
    const transition = GRAPH.transitions[0]!;
    expect(readTransitionLabel(transition, "de")).toBe("nur montags");
    expect(readTransitionLabel(transition, "fr")).toBe("Mondays only");
    expect(readTransitionLabel({ label: " " }, "de")).toBeUndefined();
    expect(readTransitionLabel(undefined, "de")).toBeUndefined();
  });
});

describe("human step keys the editor does not offer (ADR 0422)", () => {
  it("keeps notifyOnOpen and unknown human keys through hydrate and save", () => {
    const human = {
      principal: { kind: "group", ref: "finance" },
      channel: "teams",
      message: "Please approve",
      quorum: "any",
      notifyOnOpen: false,
      futureKey: { a: 1 },
    };
    const graph = hydrateGraph({
      entryStepId: "h",
      steps: [{ id: "h", kind: "human", human }],
      transitions: [],
    });
    expect(graph).not.toBeNull();
    const saved = serializeGraph(
      graph!.steps,
      graph!.edges,
      graph!.trigger,
    ) as {
      steps: Record<string, unknown>[];
    };
    expect(saved.steps[0]!["human"]).toEqual(human);
  });

  it("lets the edited fields win over a kept key of the same name", () => {
    const graph = hydrateGraph({
      entryStepId: "h",
      steps: [
        {
          id: "h",
          kind: "human",
          human: { principal: { kind: "user", ref: "u1" }, quorum: "all" },
        },
      ],
      transitions: [],
    });
    const [step] = graph!.steps;
    step!.data.human.quorum = "any";
    const saved = serializeGraph(
      graph!.steps,
      graph!.edges,
      graph!.trigger,
    ) as {
      steps: { human: Record<string, unknown> }[];
    };
    expect(saved.steps[0]!.human["quorum"]).toBe("any");
    expect(saved.steps[0]!.human).not.toHaveProperty("notifyOnOpen");
  });
});
