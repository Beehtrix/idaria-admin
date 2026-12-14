import type { AuditMode } from "@/lib/core/store-types";

export function isAuditMode(value: unknown): value is AuditMode {
  return (
    value === "single-host" || value === "allowlist" || value === "public-web"
  );
}

/**
 * The mode the kernel enforces: the stored administrator choice, else the
 * default the plugin's manifest declares, else `single-host`.
 */
export function effectiveAuditMode(
  stored: unknown,
  declaredDefault: unknown,
): AuditMode {
  if (isAuditMode(stored)) return stored;
  if (isAuditMode(declaredDefault)) return declaredDefault;
  return "single-host";
}
