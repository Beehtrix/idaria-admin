import { describe, expect, it } from "vitest";

import {
  readContentRemoval,
  readDiscretionRefusal,
  readRunLabels,
} from "./run-discretion";

describe("run content removal (ADR 0443)", () => {
  it("says how many days after the end the content went", () => {
    expect(
      readContentRemoval({
        endedAt: "2026-09-01T10:00:00Z",
        contentRemovedAt: "2026-11-30T14:00:00Z",
      }),
    ).toEqual({ removedAt: "2026-11-30T14:00:00Z", days: 90 });
  });

  it("is null while the content is there", () => {
    expect(readContentRemoval({ contentRemovedAt: null })).toBeNull();
    expect(readContentRemoval({})).toBeNull();
  });
});

describe("run discretion labels (ADR 0438)", () => {
  it("names each label by its id", () => {
    expect(
      readRunLabels({
        discretionLabels: {
          labels: [
            { kind: "context", key: "owner:u1", readers: { kind: "set" } },
            { kind: "source", system: "pleo", restricted: true },
            { kind: "access_scope", plugin: "odoo", scope: "hr" },
          ],
        },
      }),
    ).toEqual([
      { id: "context:owner:u1", kind: "context" },
      { id: "source:pleo", kind: "source" },
      { id: "access_scope:odoo:hr", kind: "access_scope" },
    ]);
    expect(readRunLabels({ discretionLabels: null })).toBeNull();
  });

  it("reads a refused flow by target and reason", () => {
    expect(
      readDiscretionRefusal("discretion_refused", {
        egress: "agent",
        target: "finance",
        violations: ["source:pleo:agent_lacks_grant"],
      }),
    ).toEqual({
      egress: "agent",
      target: "finance",
      reasons: [{ label: "source:pleo", reason: "agent_lacks_grant" }],
    });
    expect(readDiscretionRefusal("step_timeout", {})).toBeNull();
    // Without usable detail the run keeps its stored message.
    expect(readDiscretionRefusal("discretion_refused", undefined)).toBeNull();
    expect(
      readDiscretionRefusal("discretion_refused", { egress: "agent" }),
    ).toBeNull();
  });
});
