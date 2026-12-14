/**
 * Activation codes newer than `@/lib/core/activation-error`. The core list
 * reads them as `unknown`; this feature keeps its own copy for them.
 *
 * ADR 0426 — `person_data_invalid`: the manifest's person-data declaration
 * (`permissions.sql.tables`, `permissions.memory.person_paths`) is invalid.
 * The kernel names each problem in the raw message as `<at>: <problem>`
 * (`PluginPersonDataError` in `platform/pluginPersonData.ts`).
 */
import {
  type ActivationErrorCode,
  parseActivationErrorCode,
  parseActivationResult,
  type PluginActivationResult,
} from "@/lib/core/activation-error";

export const FEATURE_ACTIVATION_CODES = [
  "person_data_invalid",
  /** ADR-0423 — the version waits for the administrator's confirmation. */
  "update_confirmation_required",
  /** ADR 0460–0469 in the core — the manifest still uses a retired name. */
  "manifest_name_retired",
  /** The same hard cut — the stored setup still carries a renamed key. */
  "config_key_retired",
] as const;

export type FeatureActivationCode = (typeof FEATURE_ACTIVATION_CODES)[number];

export type ActivationCopyCode = ActivationErrorCode | FeatureActivationCode;

function isFeatureCode(value: unknown): value is FeatureActivationCode {
  return (FEATURE_ACTIVATION_CODES as readonly unknown[]).includes(value);
}

/** The code whose text `activation.<code>` describes the failure. */
export function activationCopyCode(code: unknown): ActivationCopyCode {
  return isFeatureCode(code) ? code : parseActivationErrorCode(code);
}

/**
 * The code of an `activation` object as the kernel sent it, when it is one
 * the core parser drops; else the parsed code. `parseActivationResult` keeps
 * only codes of the core list.
 */
export function rawActivationCode(
  activation: unknown,
  parsed: ActivationErrorCode | null,
): ActivationCopyCode | null {
  const raw =
    typeof activation === "object" && activation !== null
      ? (activation as Record<string, unknown>)["error_code"]
      : undefined;
  return isFeatureCode(raw) ? raw : parsed;
}

export type FeatureActivationResult = Omit<
  PluginActivationResult,
  "error_code"
> & { error_code: ActivationCopyCode | null };

/** `parseActivationResult`, keeping the codes this feature knows. */
export function parseFeatureActivation(
  raw: unknown,
): FeatureActivationResult | null {
  const parsed = parseActivationResult(raw);
  if (!parsed) return null;
  return {
    ...parsed,
    error_code:
      parsed.state === "errored"
        ? rawActivationCode(raw, parsed.error_code)
        : null,
  };
}

/** Problems of a person-data declaration only the kernel sees. */
export const PERSON_DATA_PROBLEMS = [
  "sql_not_declared",
  "foreign_prefix",
  "kernel_relation",
  "ledger_with_keys",
  "foreign_tree",
] as const;

export type PersonDataProblem = (typeof PERSON_DATA_PROBLEMS)[number];

/** The known problems a `person_data_invalid` message names, each once. */
export function personDataProblems(
  detail: string | null | undefined,
): PersonDataProblem[] {
  if (!detail) return [];
  const named = new Set(
    [...detail.matchAll(/:\s*([a-z_]+)\b/g)].map((match) => match[1]),
  );
  return PERSON_DATA_PROBLEMS.filter((problem) => named.has(problem));
}
