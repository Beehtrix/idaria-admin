import { describe, expect, it } from "vitest";

import { manualTargetHint, manualUpdateTarget } from "./update-manual";

const LATEST = {
  tag: "v0.244.0",
  url: "https://example.test/r",
  publishedAt: "2026-11-01T00:00:00Z",
  prerelease: false,
};

describe("manualUpdateTarget", () => {
  it("names the newer release", () => {
    expect(manualUpdateTarget({ latest: LATEST, updateAvailable: true })).toBe(
      "v0.244.0",
    );
  });
  it("names nothing when the latest release is not newer", () => {
    expect(
      manualUpdateTarget({ latest: LATEST, updateAvailable: false }),
    ).toBeNull();
  });
  it("names nothing when the lookup failed", () => {
    expect(
      manualUpdateTarget({ latest: null, updateAvailable: false }),
    ).toBeNull();
  });
});

describe("manualTargetHint", () => {
  const release = { source: "release" as const };
  it("gives no hint when the commands name a release", () => {
    expect(
      manualTargetHint({
        current: release,
        latest: LATEST,
        updateAvailable: true,
      }),
    ).toBeNull();
  });
  it("says no newer release for a release version that was compared", () => {
    expect(
      manualTargetHint({
        current: release,
        latest: LATEST,
        updateAvailable: false,
      }),
    ).toBe("no_target");
  });
  it.each(["floating", "unknown"] as const)(
    "does not claim a comparison for a %s version",
    (source) => {
      expect(
        manualTargetHint({
          current: { source },
          latest: LATEST,
          updateAvailable: false,
        }),
      ).toBe("no_comparison");
    },
  );
  it("does not claim a comparison when the latest release is unknown", () => {
    expect(
      manualTargetHint({
        current: release,
        latest: null,
        updateAvailable: false,
      }),
    ).toBe("no_comparison");
  });
});
