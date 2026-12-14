import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  BUNDLED_PROFILE_IDS,
  profileName,
  profileNameKey,
} from "./profile-name";

function profileCatalog(locale: string): Record<string, string> {
  const file = path.join(process.cwd(), "messages", locale, "plugins.json");
  const json = JSON.parse(readFileSync(file, "utf8")) as {
    profile: Record<string, string>;
  };
  return json.profile;
}

/** The slice of next-intl's translator the helper uses, over one catalogue. */
function lookup(locale: string) {
  const catalog = profileCatalog(locale);
  const leaf = (key: string) => key.replace(/^profile\./, "");
  return Object.assign((key: string) => catalog[leaf(key)] ?? key, {
    has: (key: string) => leaf(key) in catalog,
  });
}

/** What the kernel sends as `name` for its bundled profiles. */
const KERNEL_NAMES: Record<(typeof BUNDLED_PROFILE_IDS)[number], string> = {
  blank: "Blank Slate",
  "minimal-dev": "Minimal Dev",
  production: "Recommended Production",
};

describe("start profile names", () => {
  it.each(["de", "en"])("name every bundled profile (%s)", (locale) => {
    const catalog = profileCatalog(locale);
    const missing = BUNDLED_PROFILE_IDS.filter(
      (id) => !catalog[profileNameKey(id).replace(/^profile\./, "")],
    );
    expect(missing).toEqual([]);
  });

  it("shows bundled profiles in German instead of the kernel's English name", () => {
    const t = lookup("de");
    for (const id of BUNDLED_PROFILE_IDS) {
      const shown = profileName({ id, name: KERNEL_NAMES[id] }, t);
      expect(shown).toBe(profileCatalog("de")[`name_${id.replace(/-/g, "_")}`]);
      expect(shown).not.toBe(KERNEL_NAMES[id]);
    }
  });

  it("keeps the name from the data for a profile that is not bundled", () => {
    expect(
      profileName({ id: "acme-custom", name: "Acme Custom" }, lookup("de")),
    ).toBe("Acme Custom");
  });
});
