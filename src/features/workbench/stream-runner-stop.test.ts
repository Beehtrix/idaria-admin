import { describe, expect, it } from "vitest";

import { isCleanupAfterStoppedDone } from "./stream-runner";

const abortError = Object.assign(new Error("aborted"), { name: "AbortError" });

describe("an abort after a stopped turn", () => {
  it("is cleanup once the stopped done arrived", () => {
    expect(isCleanupAfterStoppedDone(abortError, true)).toBe(true);
  });

  it("CONTROL: stays an abort before the stopped done", () => {
    expect(isCleanupAfterStoppedDone(abortError, false)).toBe(false);
  });

  it("CONTROL: another error after the stopped done stays a failure", () => {
    expect(isCleanupAfterStoppedDone(new TypeError("network"), true)).toBe(
      false,
    );
  });
});
