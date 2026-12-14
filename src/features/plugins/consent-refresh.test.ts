import { describe, expect, it } from "vitest";

import type { PluginGrantsView } from "@/lib/core/api";

import { accessHalf, grantsHalf, refreshDecision } from "./consent-refresh";

function view(paths: string[], principals: string[], revision: string) {
  return {
    id: "p",
    declared: {
      sql: null,
      public_paths: ["/a", "/b"],
      optional_requires: [],
      access_scopes: [{ id: "s", label: { en: "S" }, reason: { en: "R" } }],
    },
    granted: {
      sql: false,
      sql_ledger: null,
      public_paths: paths,
      access_scopes: [{ scope: "s", principals }],
    },
    state: "active",
    missing: [],
    orphaned_public_paths: [],
    orphaned_access_scopes: [],
    last_activation_error: null,
    last_activation_error_at: null,
    revision,
  } as unknown as PluginGrantsView;
}

describe("refreshDecision", () => {
  const before = view(["/a"], ["group:x"], "r1");

  it("resets without edits", () => {
    const next = view(["/b"], ["group:y"], "r2");
    expect(refreshDecision(before, next, false, grantsHalf)).toBe("reset");
    expect(refreshDecision(null, next, true, grantsHalf)).toBe("reset");
  });

  it("keeps edits when only the other half and the revision moved", () => {
    const next = view(["/a"], ["group:y"], "r2");
    expect(refreshDecision(before, next, true, grantsHalf)).toBe("keep");
    const other = view(["/b"], ["group:x"], "r2");
    expect(refreshDecision(before, other, true, accessHalf)).toBe("keep");
  });

  it("is a conflict when the pane's own half changed", () => {
    const next = view(["/b"], ["group:x"], "r2");
    expect(refreshDecision(before, next, true, grantsHalf)).toBe("conflict");
    const other = view(["/a"], ["group:y"], "r2");
    expect(refreshDecision(before, other, true, accessHalf)).toBe("conflict");
  });

  it("ignores the plugin's state, not its consent", () => {
    const restarted = {
      ...view(["/a"], ["group:x"], "r2"),
      state: "errored",
      last_activation_error: "boom",
    } as PluginGrantsView;
    expect(grantsHalf(restarted)).toBe(grantsHalf(before));
  });
});
