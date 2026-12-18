import type { BoundaryPreset } from "@/lib/core/boundary-presets";

import { snakeKey } from "../shared/use-error-text";

/**
 * The `agents` message key of a boundary preset's checkbox label on the
 * Identity tab, built from the preset's `labelKey` (`presetNoPii` →
 * `personality.boundaries.presets.preset_no_pii`).
 */
export function boundaryPresetLabelKey(
  preset: Pick<BoundaryPreset, "labelKey">,
): string {
  return `personality.boundaries.presets.${snakeKey(preset.labelKey)}`;
}
