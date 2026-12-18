/**
 * Frontend mirror of the shared preset library, `BOUNDARY_PRESETS` in
 * `kernel/packages/plugin-api/src/boundaryPresets.ts` of the core — the
 * library the builder and the Quality Guard plugin both read (#1104).
 *
 * Lets the agent editor render the structured Boundaries section without
 * a round-trip to the server. `boundary-presets.test.ts` pins ids,
 * categories and label keys to the shared library, so drift fails a test.
 * A preset added here also needs its label in `messages/{de,en}/agents.json`
 * (`boundary-preset-label.test.ts`).
 *
 * @see Issue #54
 */

export type BoundaryCategory = "data" | "scope" | "authority" | "communication";

export interface BoundaryPreset {
  id: string;
  category: BoundaryCategory;
  /** Label key, read snake-cased under `agents.personality.boundaries.presets.*`. */
  labelKey: string;
}

export const BOUNDARY_PRESETS: readonly BoundaryPreset[] = [
  // data
  { id: "no-financial-data", category: "data", labelKey: "presetNoFinancial" },
  { id: "no-pii", category: "data", labelKey: "presetNoPii" },
  { id: "no-medical-data", category: "data", labelKey: "presetNoMedical" },
  {
    id: "no-individual-rankings",
    category: "data",
    labelKey: "presetNoIndividualRankings",
  },
  { id: "no-legal-advice", category: "data", labelKey: "presetNoLegal" },
  // scope
  { id: "own-domain-only", category: "scope", labelKey: "presetOwnDomain" },
  { id: "no-code-execution", category: "scope", labelKey: "presetNoCode" },
  { id: "no-external-links", category: "scope", labelKey: "presetNoExternal" },
  // authority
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
  // communication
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

export const KNOWN_BOUNDARY_PRESET_IDS: ReadonlySet<string> = new Set(
  BOUNDARY_PRESETS.map((p) => p.id),
);

export function findUnknownBoundaryPresets(
  presetIds: readonly string[],
): string[] {
  return presetIds.filter((id) => !KNOWN_BOUNDARY_PRESET_IDS.has(id));
}
