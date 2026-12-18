import { describe, expect, it } from "vitest";

import { BOUNDARY_PRESETS } from "@/lib/core/boundary-presets";

import de from "../../../../messages/de/agents.json";
import en from "../../../../messages/en/agents.json";
import { boundaryPresetLabelKey } from "./boundary-preset-label";

/** Reads a dotted message key, `undefined` when a step is missing. */
function messageAt(catalog: unknown, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (node, step) =>
        node !== null && typeof node === "object"
          ? (node as Record<string, unknown>)[step]
          : undefined,
      catalog,
    );
}

/**
 * #154 — a preset copied from the kernel library without a text showed its
 * raw message key as the checkbox label. Every preset needs a label in both
 * languages.
 */
describe("boundaryPresetLabelKey", () => {
  it("builds the key from the label key", () => {
    expect(boundaryPresetLabelKey({ labelKey: "presetNoPii" })).toBe(
      "personality.boundaries.presets.preset_no_pii",
    );
  });

  it.each([
    ["de", de],
    ["en", en],
  ])("has a %s label for every preset", (_locale, catalog) => {
    const missing = BOUNDARY_PRESETS.filter((preset) => {
      const text = messageAt(catalog, boundaryPresetLabelKey(preset));
      return typeof text !== "string" || text.trim() === "";
    }).map((preset) => preset.id);
    expect(missing).toEqual([]);
  });
});
