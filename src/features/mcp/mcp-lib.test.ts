import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/core/api";

import { discoverNotice, existingBinding } from "./mcp-lib";

const stored = {
  keyId: "key-1",
  agentId: "sales",
  readTools: ["a"],
  writeTools: [],
};

describe("existingBinding", () => {
  it("returns the stored binding of a binding_exists conflict", () => {
    const error = new ApiError(
      409,
      "conflict",
      JSON.stringify({
        error: "conflict",
        code: "binding_exists",
        binding: stored,
      }),
    );
    expect(existingBinding(error)).toEqual(stored);
  });

  it("ignores other conflicts and other errors", () => {
    expect(
      existingBinding(
        new ApiError(409, "x", JSON.stringify({ code: "agent_not_found" })),
      ),
    ).toBeNull();
    expect(
      existingBinding(
        new ApiError(400, "x", JSON.stringify({ code: "binding_exists" })),
      ),
    ).toBeNull();
    expect(existingBinding(new Error("x"))).toBeNull();
  });

  it("is null when the body names no binding or is not JSON", () => {
    expect(
      existingBinding(
        new ApiError(409, "x", JSON.stringify({ code: "binding_exists" })),
      ),
    ).toBeNull();
    expect(existingBinding(new ApiError(409, "x", "<html>"))).toBeNull();
  });
});

describe("discoverNotice (core #2532)", () => {
  it("turns a refused source variable into a notice for the server", () => {
    const error = new ApiError(
      422,
      "refused",
      JSON.stringify({
        error: "invalid_mcp_config_schema",
        code: "config_key_reserved",
        key: "NODE_OPTIONS",
      }),
    );
    expect(discoverNotice(error, "s1")).toEqual({
      kind: "refused",
      serverId: "s1",
      code: "config_key_reserved",
      key: "NODE_OPTIONS",
    });
  });

  it("leaves an unreadable config to the error block", () => {
    const error = new ApiError(
      502,
      "x",
      JSON.stringify({
        error: "mcp_discover_failed",
        code: "config_env_unavailable",
      }),
    );
    expect(discoverNotice(error, "s1")).toBeNull();
  });
});
