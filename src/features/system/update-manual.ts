import type { UpdateStatus } from "@/lib/core/api";

/**
 * The version the manual commands name. Only a release the kernel reports as
 * newer than the running one (`releaseIsNewer`); otherwise the latest tag may
 * be older than what runs, and copying the command would downgrade.
 */
export function manualUpdateTarget(
  status: Pick<UpdateStatus, "latest" | "updateAvailable">,
): string | null {
  return status.updateAvailable && status.latest ? status.latest.tag : null;
}

/**
 * Why the manual commands show the placeholder instead of a version. "No newer
 * release" is a fact only for a release version the check compared; a floating
 * or unstamped version, or a failed lookup, leaves the comparison undecided,
 * and the hint must not claim a result the status line calls unknown.
 */
export function manualTargetHint(
  status: Pick<UpdateStatus, "latest" | "updateAvailable"> & {
    current: Pick<UpdateStatus["current"], "source">;
  },
): "no_target" | "no_comparison" | null {
  if (manualUpdateTarget(status) !== null) return null;
  return status.latest !== null && status.current.source === "release"
    ? "no_target"
    : "no_comparison";
}
