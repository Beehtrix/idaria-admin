// -----------------------------------------------------------------------------
// Phase 3 / OB-67 — Personality × Quality conflict detector.
//
// Pure function with no side effects so it can be unit-tested in isolation
// and called on every Slider onChange. Conflict shapes follow
// docs/harness-platform/specs/personality-ui-v1.md §6.4.
//
// "Hard" conflicts surface as a dismissible-but-persistent banner over
// the personality pillar; "soft" conflicts render inline under each affected
// slider. Empty result = silence (no banner, no inline icons).
// -----------------------------------------------------------------------------

import type { QualityConfig } from "./builder-types";
import {
  PERSONALITY_AXIS_NEUTRAL,
  type PersonalityConfig,
} from "./personality-types";

export type ConflictSeverity = "soft" | "hard";

export interface PersonalityConflictWarning {
  /** 'hard' = banner over the pillar; 'soft' = inline at slider level. */
  severity: ConflictSeverity;
  /** Stable opaque id for React keys + dismiss-tracking. */
  id: string;
  /** Dotted source paths involved in the conflict (e.g.
   *  `'quality.sycophancy'`, `'personality.directness'`). The pillar uses
   *  these to attach inline-icons to the right Slider components. */
  axes: string[];
  /** i18n key under `builder.personality.conflicts.*` — the render site
   *  (ConflictBanner) translates it into the administrator-readable
   *  explanation shown in the banner / hover-text. Includes the
   *  recommended fix wherever a clear one exists. */
  messageKey: string;
}

/**
 * Spec §6.4 trigger rules — order matters only for the dismissal-id
 * stability (each rule has its own opaque `id`). Rule rationale lives in
 * the spec; keep the rule body terse.
 */
export function detectPersonalityConflicts(
  quality: QualityConfig | undefined,
  personality: PersonalityConfig | undefined,
): PersonalityConflictWarning[] {
  const out: PersonalityConflictWarning[] = [];
  const sycophancy = quality?.sycophancy;
  const ax = personality?.axes ?? {};
  const directness = ax.directness ?? PERSONALITY_AXIS_NEUTRAL;
  const warmth = ax.warmth ?? PERSONALITY_AXIS_NEUTRAL;
  const formality = ax.formality ?? PERSONALITY_AXIS_NEUTRAL;
  const humor = ax.humor ?? PERSONALITY_AXIS_NEUTRAL;
  const sarcasm = ax.sarcasm ?? PERSONALITY_AXIS_NEUTRAL;

  // ── Hard: Devil's-Advocate vs. diplomatic ────────────────────────────
  if (sycophancy === "high" && directness <= 30) {
    out.push({
      severity: "hard",
      id: "sycophancy-high__directness-low",
      axes: ["quality.sycophancy", "personality.directness"],
      messageKey: "sycophancyHighDirectnessLow",
    });
  }

  // ── Soft: amplification (Devil's-Advocate + very direct) ─────────────
  if (sycophancy === "high" && directness >= 70) {
    out.push({
      severity: "soft",
      id: "sycophancy-high__directness-high",
      axes: ["quality.sycophancy", "personality.directness"],
      messageKey: "sycophancyHighDirectnessHigh",
    });
  }

  // ── Soft hint: directness alone does not lift sycophancy=off ────────
  if (sycophancy === "off" && directness >= 90) {
    out.push({
      severity: "soft",
      id: "sycophancy-off__directness-veryhigh",
      axes: ["quality.sycophancy", "personality.directness"],
      messageKey: "sycophancyOffDirectnessVeryHigh",
    });
  }

  // ── Soft: stylistic cluster (formal + humorous) ─────────────────────
  if (formality >= 80 && humor >= 70) {
    out.push({
      severity: "soft",
      id: "formality-high__humor-high",
      axes: ["personality.formality", "personality.humor"],
      messageKey: "formalityHighHumorHigh",
    });
  }

  // ── Soft: sarcasm + warmth contradict each other ────────────────────
  if (sarcasm >= 70 && warmth >= 70) {
    out.push({
      severity: "soft",
      id: "sarcasm-high__warmth-high",
      axes: ["personality.sarcasm", "personality.warmth"],
      messageKey: "sarcasmHighWarmthHigh",
    });
  }

  return out;
}

/**
 * Quick checker for the Workspace-Tab badge — does the administrator need to
 * see the personality pillar because something diverges? Returns the count
 * of hard conflicts (hard = badge red, soft conflicts only ≠ no badge).
 */
export function countHardConflicts(
  warnings: readonly PersonalityConflictWarning[],
): number {
  return warnings.filter((w) => w.severity === "hard").length;
}
