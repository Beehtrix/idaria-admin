import { describe, expect, it } from "vitest";

import type { MiddlewareHealth } from "@/lib/core/platform-health";

import { projectHealth } from "./project-health";

const FULL: MiddlewareHealth = {
  reachable: true,
  body: {
    status: "ok",
    version: "sha-abc12345",
    checks: { database: "ok" },
    kg: {
      backend: "neon",
      embeddings: true,
      semanticRecall: false,
      pool: "live",
      warnings: ["embedding model missing"],
      // Not part of the typed DTO: extra fields the middleware may add.
      ...({ connectionString: "postgres://secret" } as object),
    },
    disclosure: {
      known: true,
      source: "admin",
      deviates: true,
      channels: { teams: "off" },
      inertOverrides: [],
      warnings: [],
    },
    ...({ internalHost: "10.0.0.7" } as object),
  },
};

describe("projectHealth", () => {
  it("keeps exactly the fields the screens read", () => {
    expect(projectHealth(FULL)).toEqual({
      reachable: true,
      body: {
        version: "sha-abc12345",
        checks: { database: "ok" },
        kg: {
          backend: "neon",
          embeddings: true,
          semanticRecall: false,
          pool: "live",
          warnings: ["embedding model missing"],
        },
      },
    });
  });

  it("drops status, disclosure and unknown fields", () => {
    const json = JSON.stringify(projectHealth(FULL));
    expect(json).not.toContain("disclosure");
    expect(json).not.toContain("status");
    expect(json).not.toContain("secret");
    expect(json).not.toContain("internalHost");
  });

  it("passes an unreachable middleware through", () => {
    expect(projectHealth({ reachable: false })).toEqual({ reachable: false });
  });

  it("leaves absent blocks absent (older middleware)", () => {
    expect(
      projectHealth({ reachable: true, body: { version: "1.0.0" } }),
    ).toEqual({ reachable: true, body: { version: "1.0.0" } });
    expect(projectHealth({ reachable: true, body: {} })).toEqual({
      reachable: true,
      body: {},
    });
  });

  it("filters non-string warnings and ignores a non-string version", () => {
    const out = projectHealth({
      reachable: true,
      body: {
        version: 7 as unknown as string,
        kg: {
          backend: "none",
          embeddings: true,
          semanticRecall: true,
          pool: "skipped",
          warnings: ["ok", { x: 1 }, null] as unknown as string[],
        },
      },
    });
    expect(out).toEqual({
      reachable: true,
      body: {
        kg: {
          backend: "none",
          embeddings: true,
          semanticRecall: true,
          pool: "skipped",
          warnings: ["ok"],
        },
      },
    });
  });
});
