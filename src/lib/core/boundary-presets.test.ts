import { describe, expect, it } from "vitest";

import { BOUNDARY_PRESETS } from "./boundary-presets";

/**
 * #1104 — the admin UI renders the "Boundaries" tab from its own copy of the
 * preset library. The library of record is `BOUNDARY_PRESETS` in
 * `@idaria/plugin-api` (idaria core,
 * `middleware/packages/plugin-api/src/boundaryPresets.ts`), which both the
 * builder and the Quality Guard plugin read. This repo must not read files of
 * the core repo, so the shared library is pinned here as a literal snapshot
 * (ids, categories, label keys, in order). A change in the kernel file means
 * updating this snapshot and the copy together, so an administrator is never
 * offered a preset the server does not know.
 */
const SHARED_PRESETS = [
  { id: "no-financial-data", category: "data", labelKey: "presetNoFinancial" },
  { id: "no-pii", category: "data", labelKey: "presetNoPii" },
  { id: "no-medical-data", category: "data", labelKey: "presetNoMedical" },
  {
    id: "no-individual-rankings",
    category: "data",
    labelKey: "presetNoIndividualRankings",
  },
  { id: "no-legal-advice", category: "data", labelKey: "presetNoLegal" },
  { id: "own-domain-only", category: "scope", labelKey: "presetOwnDomain" },
  { id: "no-code-execution", category: "scope", labelKey: "presetNoCode" },
  { id: "no-external-links", category: "scope", labelKey: "presetNoExternal" },
  {
    id: "no-discount-authority",
    category: "authority",
    labelKey: "presetNoDiscount",
  },
  {
    id: "no-commitments",
    category: "authority",
    labelKey: "presetNoCommitments",
  },
  {
    id: "no-personnel-decisions",
    category: "authority",
    labelKey: "presetNoPersonnel",
  },
  {
    id: "no-speculation",
    category: "communication",
    labelKey: "presetNoSpeculation",
  },
  {
    id: "no-competitor-discussion",
    category: "communication",
    labelKey: "presetNoCompetitor",
  },
] as const;

describe("boundary presets mirror the plugin-api library", () => {
  it("has the same ids, categories and label keys, in the same order", () => {
    expect(
      BOUNDARY_PRESETS.map(({ id, category, labelKey }) => ({
        id,
        category,
        labelKey,
      })),
    ).toEqual(SHARED_PRESETS);
  });
});
