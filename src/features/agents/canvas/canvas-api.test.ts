import { describe, expect, it } from "vitest";

import type { AdminAgentDto } from "@/lib/core/agents";

import { knownAreas, listedIdentity, reportsArea } from "./canvas-api";

const agent = (patch: Record<string, unknown> = {}) =>
  ({ slug: "a", name: "A", ...patch }) as unknown as AdminAgentDto;

describe("areas of the instance", () => {
  it("lists every area once, sorted, without blanks", () => {
    expect(
      knownAreas([
        agent({ area: "Vertrieb" }),
        agent({ area: " Service " }),
        agent({ area: "Vertrieb" }),
        agent({ area: null }),
        agent({ area: "  " }),
        agent(),
      ]),
    ).toEqual(["Service", "Vertrieb"]);
  });

  it("knows whether the kernel reports areas at all", () => {
    expect(reportsArea(undefined)).toBe(false);
    expect(reportsArea(agent())).toBe(false);
    expect(reportsArea(agent({ area: null }))).toBe(true);
  });
});

describe("identity from the agents list", () => {
  it("reads picture, role and colour", () => {
    expect(
      listedIdentity(
        agent({
          identity: {
            display_name: "A",
            short_description: " Leitung ",
            accent_color: "#1F3A5F",
            avatar: { etag: "0123456789abcdef0123", url: "/api/v1/x/avatar" },
          },
        }),
      ),
    ).toEqual({
      avatarUrl: "/bot-api/v1/x/avatar?v=0123456789abcdef",
      shortDescription: "Leitung",
      accentColor: "#1F3A5F",
    });
  });

  it("shows initials and no colour where the identity sets none", () => {
    expect(
      listedIdentity(
        agent({
          identity: {
            short_description: "",
            accent_color: "red",
            avatar: null,
          },
        }),
      ),
    ).toEqual({ avatarUrl: null, shortDescription: null, accentColor: null });
  });

  it("is absent on a kernel that does not list identities", () => {
    expect(listedIdentity(agent())).toBeUndefined();
    expect(listedIdentity(agent({ identity: null }))).toBeUndefined();
  });
});
