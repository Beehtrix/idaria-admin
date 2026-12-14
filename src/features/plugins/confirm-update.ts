import { callJson } from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

import { parseErrorBody } from "./plugins-api";

/**
 * ADR-0423 — a plugin version that stops declaring tools `conductor_only`
 * does not start (`update_confirmation_required`) until an administrator confirms
 * that agents holding the plugin may now call them.
 */
export type ConfirmUpdateResult = {
  toVersion: string;
  conductorOnlyRemoved: string[];
  /** `true`: it runs again. `false` with `restartPending`: after a restart;
   *  without: the plugin is set inactive and stays so. */
  activated: boolean;
  restartPending: boolean;
};

function strings(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((x): x is string => typeof x === "string" && x !== "")
    : [];
}

export async function confirmPluginUpdate(
  pluginId: string,
  toVersion: string,
): Promise<ConfirmUpdateResult> {
  const res = await callJson<Record<string, unknown>>(
    `/v1/admin/runtime/installed/${encodeURIComponent(pluginId)}/confirm-update`,
    { method: "POST", body: JSON.stringify({ to_version: toVersion }) },
  );
  return {
    toVersion: typeof res.to_version === "string" ? res.to_version : toVersion,
    conductorOnlyRemoved: strings(res.conductor_only_removed),
    activated: res.activated === true,
    restartPending: res.restart_pending === true,
  };
}

/** The version and tools a `runtime.version_mismatch` names: another version waits. */
export function waitingUpdate(
  error: unknown,
): { toVersion: string; tools: string[] } | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = parseErrorBody(error);
  if (body?.code !== "runtime.version_mismatch") return null;
  const details = body.details as
    { to_version?: unknown; conductor_only_removed?: unknown } | undefined;
  if (typeof details?.to_version !== "string") return null;
  return {
    toVersion: details.to_version,
    tools: strings(details.conductor_only_removed),
  };
}

/** The error code of a refused confirmation, when it is one this screen names. */
export const CONFIRM_UPDATE_CODES = [
  "runtime.version_mismatch",
  "runtime.nothing_to_confirm",
  "runtime.reactivate_failed",
] as const;

export type ConfirmUpdateCode = (typeof CONFIRM_UPDATE_CODES)[number];

export function confirmUpdateCode(error: unknown): ConfirmUpdateCode | null {
  const code = parseErrorBody(error)?.code;
  return (CONFIRM_UPDATE_CODES as readonly unknown[]).includes(code)
    ? (code as ConfirmUpdateCode)
    : null;
}

/**
 * The tools the kernel's activation error names ("… no longer runs a, b only
 * as workflow steps …"); empty when the message has another form.
 */
export function toolsFromActivationDetail(
  detail: string | null | undefined,
): string[] {
  const match = /no longer runs (.+?) only as workflow steps/.exec(
    detail ?? "",
  );
  if (!match?.[1]) return [];
  return match[1]
    .split(",")
    .map((tool) => tool.trim())
    .filter((tool) => tool !== "");
}
