/**
 * K4a — a handoff publishes off unless a template asks to enable it, and the
 * zone field starts from the stored zones of the handoff's slug.
 */
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/core/api";

import { handoffStart, isUntouchedTemplateCopy } from "./designer-start";

const graph = { triggers: [] };

describe("handoffStart", () => {
  it("publishes off unless the handoff asks to enable", async () => {
    const load = vi.fn(async () => ({ schedules: [] }));
    expect((await handoffStart({ graph }, load)).enable).toBe(false);
    expect((await handoffStart({ graph, enable: true }, load)).enable).toBe(
      true,
    );
    expect((await handoffStart({ graph, enable: false }, load)).enable).toBe(
      false,
    );
  });

  it("knows a new handoff without a slug has no stored zones", async () => {
    const load = vi.fn();
    expect((await handoffStart({ graph }, load)).zones).toEqual({});
    expect(load).not.toHaveBeenCalled();
  });

  it("reads the stored zones of an existing slug", async () => {
    const load = vi.fn(async () => ({
      schedules: [{ cron: "30 9 * * 1-5", timezone: "Europe/Berlin" }],
    }));
    const start = await handoffStart({ graph, slug: "belege" }, load);
    expect(load).toHaveBeenCalledWith("belege");
    expect(start.zones).toEqual({ "30 9 * * 1-5": "Europe/Berlin" });
  });

  it("treats a slug the kernel does not know as new", async () => {
    const load = vi.fn(async () => {
      throw new ApiError(
        404,
        "GET failed: 404",
        '{"code":"conductor.not_found"}',
      );
    });
    expect((await handoffStart({ graph, slug: "neu" }, load)).zones).toEqual(
      {},
    );
  });

  it("leaves the zones unknown when the lookup fails otherwise", async () => {
    const failing = vi.fn(async () => {
      throw new ApiError(500, "GET failed: 500", "");
    });
    const noSchedules = vi.fn(async () => ({}));
    expect(
      (await handoffStart({ graph, slug: "belege" }, failing)).zones,
    ).toBeNull();
    expect(
      (await handoffStart({ graph, slug: "belege" }, noSchedules)).zones,
    ).toBeNull();
  });
});

describe("isUntouchedTemplateCopy (B4)", () => {
  const template = {
    id: "plugin:x:t",
    version: 1,
    latestVersion: 1,
    updateAvailable: false,
  };
  it("is a template copy while the first version is active", () => {
    expect(isUntouchedTemplateCopy({ template, activeVersionNumber: 1 })).toBe(
      true,
    );
  });
  it("is the administrator's once a later version was published", () => {
    expect(isUntouchedTemplateCopy({ template, activeVersionNumber: 2 })).toBe(
      false,
    );
  });
  it("needs both the template and the version number", () => {
    expect(isUntouchedTemplateCopy({ activeVersionNumber: 1 })).toBe(false);
    expect(isUntouchedTemplateCopy({ template })).toBe(false);
    expect(isUntouchedTemplateCopy(null)).toBe(false);
  });
});
