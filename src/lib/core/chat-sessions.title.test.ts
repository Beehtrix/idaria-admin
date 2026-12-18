import { describe, expect, it } from "vitest";

import { deriveTitle } from "./chat-sessions";

describe("deriveTitle", () => {
  it("keeps an emoji whole when the 60-character cut falls inside it", () => {
    // 🧾 sits at UTF-16 index 58: a cut by code unit kept only "\ud83e".
    const title = deriveTitle(
      "Bitte prüfe die Reisekosten vom März fürs Projekt Kranich 🧾 und fasse kurz zusammen",
    );
    expect(title).toBe(
      "Bitte prüfe die Reisekosten vom März fürs Projekt Kranich 🧾…",
    );
    expect(title.isWellFormed()).toBe(true);
  });

  it("does not split an emoji made of several code points", () => {
    const family = "👨‍👩‍👧";
    const title = deriveTitle(`${"a".repeat(58)}${family} und mehr`);
    expect(title).toBe(`${"a".repeat(58)}${family}…`);
  });

  it("keeps a title of exactly 60 characters", () => {
    const sixty = `${"b".repeat(58)}🧾🧾`;
    expect(deriveTitle(sixty)).toBe(sixty);
  });

  it("collapses whitespace and falls back for an empty message", () => {
    expect(deriveTitle("  Hallo\n  Welt ")).toBe("Hallo Welt");
    expect(deriveTitle("   ")).toBe("Neuer Chat");
    expect(deriveTitle(undefined)).toBe("Neuer Chat");
  });
});
