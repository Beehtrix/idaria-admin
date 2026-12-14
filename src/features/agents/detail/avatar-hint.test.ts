import { describe, expect, it } from "vitest";

import { hasCapability } from "@/lib/admin-capabilities";

import de from "../../../../messages/de/agents.json";
import en from "../../../../messages/en/agents.json";
import { avatarHintKey } from "./avatar-hint";

const NO_MICROSOFT = {
  teamsChannel: false,
  teamsProvisioner: false,
  teamsSignIn: false,
  entraDirectory: false,
  entraSignIn: false,
};

/** #54 — the Teams package hint shows only where Teams identities exist. */
describe("avatarHintKey", () => {
  it("keeps the Teams hint while the summary is not known", () => {
    expect(avatarHintKey(hasCapability(null, "teamsProvisioner"))).toBe(
      "identity.avatar_hint",
    );
  });

  it("names the file rules alone without the connector", () => {
    expect(avatarHintKey(hasCapability(NO_MICROSOFT, "teamsProvisioner"))).toBe(
      "identity.avatar_hint_plain",
    );
  });

  it("names Teams with the connector", () => {
    expect(
      avatarHintKey(
        hasCapability(
          { ...NO_MICROSOFT, teamsProvisioner: true },
          "teamsProvisioner",
        ),
      ),
    ).toBe("identity.avatar_hint");
  });

  it("has both texts in both languages, the plain one without Teams", () => {
    for (const catalog of [de, en]) {
      expect(catalog.identity.avatar_hint).toMatch(/Teams/);
      expect(catalog.identity.avatar_hint_plain).toBeTruthy();
      expect(catalog.identity.avatar_hint_plain).not.toMatch(/Teams/);
    }
  });
});
