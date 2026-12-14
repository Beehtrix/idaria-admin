import { describe, expect, it } from "vitest";

import { effectiveAuditMode } from "./audit-mode";

describe("effectiveAuditMode", () => {
  it("shows the manifest default while nothing is stored (core #3058)", () => {
    expect(effectiveAuditMode(undefined, "public-web")).toBe("public-web");
  });

  it("prefers the stored administrator choice", () => {
    expect(effectiveAuditMode("single-host", "public-web")).toBe("single-host");
  });

  it("falls back to single-host without a usable value", () => {
    expect(effectiveAuditMode(undefined, undefined)).toBe("single-host");
    expect(effectiveAuditMode("open", "everything")).toBe("single-host");
  });
});
