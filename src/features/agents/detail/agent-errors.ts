import { parseAdminAgentErrorCode } from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

/** ADR 0216 / 0277: the stored value moved past the one the form was read at. */
export function isRevisionConflict(error: unknown): boolean {
  const code = parseAdminAgentErrorCode(error);
  return (
    code === "config_revision_conflict" || code === "identity_revision_conflict"
  );
}

/** The plugin id of a 409 `blueprint_plugin_not_running`, or `null`. */
export function blueprintPluginNotRunning(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  try {
    const body = JSON.parse(error.body) as {
      error?: unknown;
      plugin_id?: unknown;
    };
    return body.error === "blueprint_plugin_not_running" &&
      typeof body.plugin_id === "string"
      ? body.plugin_id
      : null;
  } catch {
    return null;
  }
}
