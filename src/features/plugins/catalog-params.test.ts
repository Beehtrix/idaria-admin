import { describe, expect, it } from "vitest";

import { KINDS, parseKind } from "./catalog-params";

describe("parseKind", () => {
  it("accepts every kind the kernel knows", () => {
    for (const kind of [
      "skill",
      "model",
      "blueprint",
      "system-function",
      "agent-template",
    ]) {
      expect(parseKind(kind)).toBe(kind);
    }
  });

  it("falls back to all for anything else", () => {
    expect(parseKind(undefined)).toBe("all");
    expect(parseKind("nonsense")).toBe("all");
  });

  it("lists each kind once", () => {
    expect(new Set(KINDS).size).toBe(KINDS.length);
  });
});
