import { describe, expect, it } from "vitest";

import {
  MODERATOR_TABS,
  parseDetailTab,
  resolveTab,
  STANDARD_TABS,
  tabsFor,
} from "./detail-tabs";

describe("detail tabs", () => {
  it("parses known tabs and falls back to identity", () => {
    expect(parseDetailTab("work")).toBe("work");
    expect(parseDetailTab("nope")).toBe("identity");
    expect(parseDetailTab(undefined)).toBe("identity");
  });

  it("offers a moderator none of the tabs the kernel refuses", () => {
    expect(tabsFor(true)).toBe(MODERATOR_TABS);
    for (const refused of ["plugins", "tools", "peers", "memory", "work"]) {
      expect(MODERATOR_TABS).not.toContain(refused);
    }
    expect(STANDARD_TABS).not.toContain("engine");
    expect(STANDARD_TABS).not.toContain("moderation");
  });

  it("lands a deep link to a missing tab on the first one", () => {
    expect(resolveTab("plugins", MODERATOR_TABS)).toBe("identity");
    expect(resolveTab("engine", MODERATOR_TABS)).toBe("engine");
    expect(resolveTab("engine", STANDARD_TABS)).toBe("identity");
  });
});
