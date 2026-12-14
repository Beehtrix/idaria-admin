import { describe, expect, it } from "vitest";

import {
  connectTeamsLinks,
  hasCapability,
  parseCapabilities,
  teamsSignInHref,
} from "./admin-capabilities";

const ALL_FALSE = {
  teamsChannel: false,
  teamsProvisioner: false,
  teamsSignIn: false,
  entraDirectory: false,
  entraSignIn: false,
};

describe("parseCapabilities", () => {
  it("reads the five flags", () => {
    expect(
      parseCapabilities({ capabilities: { ...ALL_FALSE, teamsChannel: true } }),
    ).toEqual({ ...ALL_FALSE, teamsChannel: true });
  });

  it("drops unknown extra keys", () => {
    expect(
      parseCapabilities({ capabilities: { ...ALL_FALSE, slackChannel: true } }),
    ).toEqual(ALL_FALSE);
  });

  it.each([
    null,
    "x",
    {},
    { capabilities: null },
    { capabilities: { ...ALL_FALSE, entraSignIn: "yes" } },
    { capabilities: { teamsChannel: false } },
  ])("treats %j as not known", (payload) => {
    expect(parseCapabilities(payload)).toBeNull();
  });
});

describe("hasCapability", () => {
  it("fails open while the summary is not known", () => {
    expect(hasCapability(null, "entraDirectory")).toBe(true);
  });

  it("follows the flag once known", () => {
    expect(hasCapability(ALL_FALSE, "entraDirectory")).toBe(false);
    expect(
      hasCapability({ ...ALL_FALSE, entraDirectory: true }, "entraDirectory"),
    ).toBe(true);
  });
});

describe("teamsSignInHref", () => {
  it("keeps the anchor while unknown or with the connector", () => {
    expect(teamsSignInHref(null)).toBe("/access/auth#teams");
    expect(teamsSignInHref({ ...ALL_FALSE, teamsProvisioner: true })).toBe(
      "/access/auth#teams",
    );
  });

  it("drops the anchor without the connector", () => {
    expect(teamsSignInHref(ALL_FALSE)).toBe("/access/auth");
  });
});

describe("connectTeamsLinks (ADR 0412)", () => {
  it("shows no card while the summary is not known", () => {
    expect(connectTeamsLinks(null)).toBeNull();
  });

  it("shows no card where the Teams surfaces show", () => {
    expect(
      connectTeamsLinks({ ...ALL_FALSE, teamsProvisioner: true }),
    ).toBeNull();
  });

  it("links both plugins on an instance without Teams", () => {
    expect(connectTeamsLinks(ALL_FALSE)).toEqual(["channel", "connector"]);
  });

  it("links only the connector when the channel is there", () => {
    expect(connectTeamsLinks({ ...ALL_FALSE, teamsChannel: true })).toEqual([
      "connector",
    ]);
  });
});
