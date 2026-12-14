import { ApiError } from "@/lib/core/api";

/**
 * Reasons an administrator may lift. `no_person_owner` and `hygiene` would only be
 * retired again by the next run, so they get no button.
 */
export const ALLOWABLE_REASONS: ReadonlySet<string> = new Set([
  "memory_deleted",
  "discretion",
]);

/** The reasons the catalog words; anything else is shown raw. */
export const KNOWN_REASONS: ReadonlySet<string> = new Set([
  "memory_deleted",
  "no_person_owner",
  "hygiene",
  "discretion",
]);

const KNOWN_ERRORS: ReadonlySet<string> = new Set([
  "bulk.unretire_not_found",
  "bulk.unretire_no_person_owner",
  "bulk.unretire_unsupported",
  "audit_write_failed",
]);

/** Catalog key (under `bulk_promote.retired.error`) for a failed call. */
export function retiredErrorKey(error: unknown): string {
  if (
    error instanceof ApiError &&
    error.code !== null &&
    KNOWN_ERRORS.has(error.code)
  ) {
    return error.code.replace(/\./g, "_");
  }
  return "failed";
}
