import { describe, expect, it } from "vitest";

import {
  fieldHelp,
  fieldLabel,
  helpPatch,
  labelPatch,
} from "./setup-field-text";

const localized = {
  key: "api_key",
  label: "API key",
  label_localized: { en: "API key", de: "API-Schlüssel" },
  help_localized: { en: "From the admin page", de: "Aus der Admin-Seite" },
};

describe("Builder setup field text in the UI locale (WUI-22)", () => {
  it("shows the text of the current locale", () => {
    expect(fieldLabel(localized, "de")).toBe("API-Schlüssel");
    expect(fieldHelp(localized, "en")).toBe("From the admin page");
  });

  it("edits the current locale and keeps the other translation", () => {
    expect(labelPatch(localized, "de", "Zugangsschlüssel")).toEqual({
      label_localized: { en: "API key", de: "Zugangsschlüssel" },
    });
    expect(helpPatch(localized, "en", "From settings")).toEqual({
      help_localized: { en: "From settings", de: "Aus der Admin-Seite" },
    });
  });

  it("keeps plain text for a field without a translation", () => {
    const plain = { key: "url", label: "URL", description: "Base URL" };
    expect(fieldLabel(plain, "de")).toBe("URL");
    expect(labelPatch(plain, "de", "")).toEqual({ label: undefined });
    expect(helpPatch(plain, "de", "Basis")).toEqual({ description: "Basis" });
  });

  it("clears help and its description fallback together", () => {
    const both = { key: "url", help: "Current", description: "Legacy" };
    const cleared = { ...both, ...helpPatch(both, "de", "") };
    expect(fieldHelp(cleared, "de")).toBe("");
    expect(helpPatch(both, "de", "Neu")).toEqual({ help: "Neu" });
  });
});
