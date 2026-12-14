// -----------------------------------------------------------------------------
// Personality-UI types — TS-Mirror of `PersonalityConfigSchema` in
// middleware/src/plugins/builder/agentSpec.ts. Phase 4 (`harness-personality`,
// conditional) will move the canonical Zod schema into
// middleware/packages/plugin-api/src/personality.ts; this mirror exists so the
// Browser-View has a stable typed surface without importing the middleware
// bundle at compile time. Keep in sync manually until the schema is
// promoted to a shared package.
// -----------------------------------------------------------------------------

/** The 8 core axes — primary slider block (always visible). */
export const CORE_PERSONALITY_AXES = [
  "formality",
  "directness",
  "warmth",
  "humor",
  "sarcasm",
  "conciseness",
  "proactivity",
  "autonomy",
] as const;

/** The 4 extended axes — secondary slider block (collapsed by default). */
export const EXTENDED_PERSONALITY_AXES = [
  "risk_tolerance",
  "creativity",
  "drama",
  "philosophy",
] as const;

export type CorePersonalityAxis = (typeof CORE_PERSONALITY_AXES)[number];
export type ExtendedPersonalityAxis =
  (typeof EXTENDED_PERSONALITY_AXES)[number];
export type PersonalityAxisKey = CorePersonalityAxis | ExtendedPersonalityAxis;

export const ALL_PERSONALITY_AXES: readonly PersonalityAxisKey[] = [
  ...CORE_PERSONALITY_AXES,
  ...EXTENDED_PERSONALITY_AXES,
];

/** Range 0–100, default 50 = neutral (Family-Default behaviour). */
export type PersonalityAxisValue = number;

export type PersonalityAxes = Partial<
  Record<PersonalityAxisKey, PersonalityAxisValue>
>;

export interface PersonalityConfig {
  /** Optional template id (e.g. "software-engineer"). When set, Slider
   *  values originate from the template; "Reset to template" restores
   *  them. Templates ship with the Phase-4 `harness-personality` plugin —
   *  Phase 3 only carries the slot. */
  template?: string;
  axes?: PersonalityAxes;
  /** Free-text override / clarifications. 2000-char cap (server-side). */
  custom_notes?: string;
}

/*
 * #1887 — the axis names and slider end labels live in the message catalogue
 * under `builder.personality.axes.<axisKey>.{name,left,right}` (read through
 * `usePersonalityAxisCopy`), next to the per-axis `description`. Left = lower-end
 * behaviour, right = upper-end behaviour; range 0–100, 50 = neutral.
 */

/** The scale's middle: where an unset axis is drawn when no model baseline is
 *  known (#1893). Not "neutral" for the compiler, which measures against the
 *  model family's own level. */
export const PERSONALITY_AXIS_NEUTRAL = 50;

/**
 * Kebab-case preset/template id → the camelCase segment its copy lives under
 * (`customer-service` → `customerService`).
 *
 * The data modules key their entries by the id the SPEC persists; the message
 * catalogue keys them the way the rest of the catalogue is keyed. One mapper,
 * because three copies of it (gallery, culture dropdown, agent identity) is
 * three chances for a label to silently render as its own key.
 */
export function personalityMessageId(id: string): string {
  return id.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
}

/** Hard cap for `custom_notes`; the Builder-Tool enforces this server-side. */
export const PERSONALITY_CUSTOM_NOTES_MAX_LENGTH = 2000;
