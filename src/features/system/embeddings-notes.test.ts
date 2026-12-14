import { describe, expect, it } from "vitest";

import { dedupResultKey } from "./embeddings-notes";

const base = { applied: false, value: 0.45, previous: null };

describe("dedupResultKey", () => {
  it("speaks only for outcomes that changed or kept something", () => {
    expect(dedupResultKey({ ...base, applied: true, reason: "applied" })).toBe(
      "dedup.applied",
    );
    expect(dedupResultKey({ ...base, reason: "admin-set" })).toBe("dedup.kept");
    expect(
      dedupResultKey({ ...base, value: null, reason: "admin-set" }),
    ).toBeNull();
    expect(dedupResultKey({ ...base, reason: "cleared" })).toBe(
      "dedup.cleared",
    );
    for (const reason of [
      "unchanged",
      "no-recommendation",
      "no-knowledge-graph",
    ] as const) {
      expect(dedupResultKey({ ...base, reason })).toBeNull();
    }
    expect(dedupResultKey(null)).toBeNull();
  });
});
