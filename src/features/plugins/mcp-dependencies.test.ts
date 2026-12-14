import { describe, expect, it } from "vitest";

import { serverProvenance } from "@/features/mcp/server-provenance";

import { mcpDependenciesOf, mcpDependencyRows } from "./mcp-dependencies";

describe("plugin MCP dependencies (ADR 0418)", () => {
  it("reads the manifest's dependencies tolerantly", () => {
    expect(
      mcpDependenciesOf({
        mcp_dependencies: [
          { catalog_id: "pleo", tools: ["list_expenses", 3] },
          { tools: ["x"] },
        ],
      }),
    ).toEqual([{ catalog_id: "pleo", tools: ["list_expenses"] }]);
    expect(mcpDependenciesOf({})).toEqual([]);
  });

  it("shows granted tools, what is missing and where to fix it", () => {
    const rows = mcpDependencyRows({
      declared: {
        mcp_dependencies: [
          { catalog_id: "pleo", tools: ["a", "b"] },
          { catalog_id: "candis", tools: ["c"] },
          { catalog_id: "odoo", tools: ["d"] },
        ],
      },
      granted: {
        mcp_tools: [
          { server_id: "s1", catalog_id: "pleo", tools: ["a"] },
          { server_id: "s3", catalog_id: "odoo", tools: ["d"] },
        ],
      },
      missing: [
        {
          kind: "mcp_tools",
          catalog_id: "pleo",
          server_id: "s1",
          tools: ["b"],
        },
        {
          kind: "mcp_tools",
          catalog_id: "candis",
          server_id: null,
          tools: ["c"],
        },
        { kind: "sql", ledger: "x" },
      ],
    });
    expect(rows).toEqual([
      {
        catalogId: "pleo",
        requested: ["a", "b"],
        granted: [{ serverId: "s1", tools: ["a"] }],
        missing: ["b"],
        action: { kind: "grant", href: "/capabilities/mcp?server=s1" },
      },
      {
        catalogId: "candis",
        requested: ["c"],
        granted: [],
        missing: ["c"],
        action: { kind: "connect", href: "/capabilities/mcp?connect=candis" },
      },
      {
        catalogId: "odoo",
        requested: ["d"],
        granted: [{ serverId: "s3", tools: ["d"] }],
        missing: [],
        action: null,
      },
    ]);
  });
});

describe("server source marks (ADR 0418)", () => {
  it("tells a Hub entry, an MCP source hit and a typed address apart", () => {
    expect(serverProvenance({ catalogId: "pleo", source: "manual" })).toBe(
      "hub",
    );
    expect(serverProvenance({ source: "marketplace", mcpSourceId: "r1" })).toBe(
      "mcp_source",
    );
    expect(serverProvenance({ source: "manual", catalogId: null })).toBe(
      "manual",
    );
  });
});
