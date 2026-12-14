import { describe, expect, it } from "vitest";

import {
  matchingTemplate,
  type PermissionState,
  planTemplate,
  writesOf,
} from "./canvas-permission-templates";

const state = (patch: Partial<PermissionState> = {}): PermissionState => ({
  availability: {
    everyone: false,
    channels: ["teams"],
    principals: ["group:vertrieb"],
  },
  consultable: true,
  mayConsult: true,
  ...patch,
});

describe("permission templates", () => {
  it("basic opens the agent to everyone in every channel", () => {
    const plan = planTemplate("basic", state());
    expect(plan.changes).toEqual([
      { field: "everyone", from: false, to: true },
      { field: "channels", from: ["teams"], to: null },
    ]);
    // Named people stay: they are not removed, „everyone“ covers them.
    expect(plan.next.availability.principals).toEqual(["group:vertrieb"]);
    expect(writesOf(plan)).toEqual({ availability: true, switches: false });
  });

  it("department keeps the named people and the channels", () => {
    const plan = planTemplate(
      "department",
      state({
        availability: {
          everyone: true,
          channels: null,
          principals: ["group:hr"],
        },
      }),
    );
    expect(plan.changes).toEqual([
      { field: "everyone", from: true, to: false },
    ]);
    expect(plan.next.availability.channels).toBeNull();
    expect(plan.reachesNobody).toBe(false);
  });

  it("confidential cannot be asked by colleagues", () => {
    const plan = planTemplate("confidential", state());
    expect(plan.changes).toEqual([
      { field: "consultable", from: true, to: false },
    ]);
    expect(writesOf(plan)).toEqual({ availability: false, switches: true });
  });

  it("warns when nobody would be left to use the agent", () => {
    const plan = planTemplate(
      "department",
      state({
        availability: { everyone: true, channels: null, principals: [] },
      }),
    );
    expect(plan.reachesNobody).toBe(true);
  });

  it("changes nothing when the state already matches", () => {
    const current = state({
      availability: { everyone: true, channels: null, principals: [] },
    });
    expect(planTemplate("basic", current).changes).toEqual([]);
    expect(matchingTemplate(current)).toBe("basic");
    expect(matchingTemplate(state({ mayConsult: false }))).toBeNull();
  });

  it("compares channel lists regardless of order", () => {
    const current = state({
      availability: {
        everyone: false,
        channels: ["web", "teams"],
        principals: ["group:x"],
      },
    });
    expect(planTemplate("department", current).changes).toEqual([]);
  });
});
