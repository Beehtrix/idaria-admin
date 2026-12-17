import { describe, expect, it } from "vitest";

import { pendingFilesOf } from "./chat-sessions";

describe("pendingFilesOf", () => {
  it("reads the count of the generated_files_pending warning", () => {
    expect(
      pendingFilesOf({
        ok: true,
        routinesPaused: 0,
        warnings: [
          { code: "something_else" },
          { code: "generated_files_pending", params: { count: "2" } },
        ],
      }),
    ).toBe(2);
  });

  it("is 0 without that warning", () => {
    expect(pendingFilesOf({ ok: true, routinesPaused: 0 })).toBe(0);
    expect(pendingFilesOf({ warnings: [{ code: "other" }] })).toBe(0);
  });

  it("is 0 for a body of another shape", () => {
    expect(pendingFilesOf(null)).toBe(0);
    expect(pendingFilesOf("ok")).toBe(0);
    expect(pendingFilesOf({ warnings: "x" })).toBe(0);
    expect(
      pendingFilesOf({
        warnings: [{ code: "generated_files_pending", params: { count: "x" } }],
      }),
    ).toBe(0);
    expect(
      pendingFilesOf({ warnings: [{ code: "generated_files_pending" }] }),
    ).toBe(0);
  });
});
