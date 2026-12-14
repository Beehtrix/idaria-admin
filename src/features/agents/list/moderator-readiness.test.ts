import { describe, expect, it } from "vitest";

import {
  engineGrantState,
  isModeratorReady,
  type ModerationEngineLoad,
  moderatorChannels,
} from "./moderator-readiness";

const ready: ModerationEngineLoad = {
  phase: "loaded",
  status: { state: "ready", pluginId: "@idaria/moderator" },
};

const withPlugins = (enabled?: boolean) => ({
  plugins:
    enabled === undefined
      ? []
      : [{ id: "@idaria/moderator", enabled, config: {} }],
});

describe("engineGrantState", () => {
  it("reads the moderator's row for the bound engine", () => {
    expect(engineGrantState(withPlugins(true), ready)).toBe("attached");
    expect(engineGrantState(withPlugins(false), ready)).toBe("disabled");
    expect(engineGrantState(withPlugins(), ready)).toBe("missing");
  });

  it("has nothing to attach without a single engine", () => {
    expect(engineGrantState(withPlugins(true), { phase: "failed" })).toBe(
      "no_engine",
    );
    expect(
      engineGrantState(withPlugins(true), {
        phase: "loaded",
        status: { state: "none" },
      }),
    ).toBe("no_engine");
  });
});

describe("moderatorChannels", () => {
  it("checks Teams only for Teams", () => {
    expect(
      moderatorChannels({ own_bot_channels: ["teams", "slack"] }, "missing"),
    ).toEqual({ ready: true, channels: ["slack"] });
    expect(moderatorChannels({}, "ready")).toEqual({
      ready: true,
      channels: ["teams"],
    });
    expect(moderatorChannels({}, "provisioning").ready).toBe(false);
  });
});

describe("isModeratorReady", () => {
  it("needs identity, a usable engine and the attached grant", () => {
    const agent = { ...withPlugins(true), own_bot_channels: ["discord"] };
    expect(isModeratorReady(agent, "missing", ready)).toBe(true);
    expect(isModeratorReady(agent, "missing", { phase: "loading" })).toBe(
      false,
    );
    expect(isModeratorReady({ ...agent, plugins: [] }, "missing", ready)).toBe(
      false,
    );
  });
});
