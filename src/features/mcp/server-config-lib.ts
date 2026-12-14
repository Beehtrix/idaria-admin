import type {
  McpConfigField,
  McpServerConfigState,
  McpServerNode,
} from "@/lib/core/agent-builder";
import { ApiError } from "@/lib/core/api";

/**
 * #2414 — a stdio config key is the name of an environment variable. Same
 * rule as the kernel (`STDIO_ENV_KEY_PATTERN`): either case, because some
 * tools read lower-case names (`npm_config_cache`). Reserved names are the
 * kernel's call; its refusal codes have a sentence in `mcp.config.error`.
 */
export const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Refusal codes of `PUT …/config` for a stdio schema (#2414). */
export const CONFIG_ERROR_CODES = [
  "config_schema_invalid",
  "config_schema_too_many",
  "config_key_invalid",
  "config_key_reserved",
  "config_key_duplicate",
] as const;

export function isConfigErrorCode(code: string | null): code is string {
  return (
    code !== null && (CONFIG_ERROR_CODES as readonly string[]).includes(code)
  );
}

/** The `key` a schema refusal names, read from the raw error body. */
export function refusedConfigKey(body: string): string | null {
  const parsed: unknown = (() => {
    try {
      return JSON.parse(body);
    } catch {
      return null;
    }
  })();
  if (!parsed || typeof parsed !== "object") return null;
  const key = (parsed as Record<string, unknown>).key;
  return typeof key === "string" ? key : null;
}

/**
 * `what` for `McpError` when the kernel refused a stdio schema, so the
 * admin reads the reason in plain words; empty for any other error.
 */
export function configErrorWhat(
  error: unknown,
  t: (key: string, values: { key: string }) => string,
): { what?: string } {
  if (!(error instanceof ApiError) || !isConfigErrorCode(error.code)) {
    return {};
  }
  const key = refusedConfigKey(error.body) ?? "";
  return { what: t(`config.error.${error.code}`, { key }) };
}

/**
 * Core #2529 — the stored keys the kernel refuses as environment variables;
 * empty for older middleware, which does not report them.
 */
export function refusedEnvKeys(
  server: Pick<McpServerNode, "refusedEnvKeys">,
): string[] {
  return (server.refusedEnvKeys ?? []).map((entry) => entry.key);
}

/**
 * Core #2532 — `what` and `todo` for a catalog import the kernel refused
 * because the entry declares a variable it refuses; empty for any other
 * error. The next step only fits a refused key, not a malformed schema.
 */
export function importRefusalText(
  error: unknown,
  t: (key: string, values?: { key: string }) => string,
): { what?: string; todo?: string } {
  const what = configErrorWhat(error, t);
  if (!what.what) return {};
  const keyRefused =
    error instanceof ApiError && (error.code ?? "").startsWith("config_key_");
  return keyRefused ? { ...what, todo: t("config.refused_import_next") } : what;
}

/** `{name}` placeholders of a command line, as the kernel reads them. */
export function commandPlaceholders(endpoint: string | null): Set<string> {
  return new Set(
    [...(endpoint ?? "").matchAll(/\{([^}]+)\}/g)].map((m) => m[1] ?? ""),
  );
}

export type EnvKeyProblem = "empty" | "invalid" | "duplicate";

/** Why `key` cannot become a new field next to `taken`, or `null`. */
export function envKeyProblem(
  key: string,
  taken: readonly string[],
): EnvKeyProblem | null {
  if (key === "") return "empty";
  if (!ENV_KEY_PATTERN.test(key)) return "invalid";
  if (taken.includes(key)) return "duplicate";
  return null;
}

/** A new field as the administrator typed it; the label falls back to the key. */
export function newEnvField(input: {
  key: string;
  label: string;
  required: boolean;
  secret: boolean;
}): McpConfigField {
  return {
    key: input.key,
    label: input.label.trim() || input.key,
    type: "string",
    required: input.required,
    secret: input.secret,
  };
}

export type ConfigSaveBody = {
  schema: McpConfigField[];
  config: Record<string, string>;
  secrets: Record<string, string>;
};

/**
 * What `PUT …/config` gets: the whole schema, every plain value, and only the
 * secrets typed in now. An empty secret is left out, which keeps the stored one.
 */
export function configToSave(
  schema: readonly McpConfigField[],
  valueOf: (key: string) => string,
  secrets: Readonly<Record<string, string>>,
): ConfigSaveBody {
  return {
    schema: [...schema],
    config: Object.fromEntries(
      schema
        .filter((field) => !field.secret)
        .map((field) => [field.key, valueOf(field.key)]),
    ),
    secrets: Object.fromEntries(
      schema
        .filter((field) => field.secret && secrets[field.key])
        .map((field) => [field.key, secrets[field.key] ?? ""]),
    ),
  };
}

/** What GET …/config would answer right after `body` was saved. */
export function savedState(
  before: McpServerConfigState,
  body: ConfigSaveBody,
): McpServerConfigState {
  const secretKeys = new Set(
    body.schema.filter((field) => field.secret).map((field) => field.key),
  );
  return {
    schema: body.schema,
    config: body.config,
    secretsSet: Object.fromEntries(
      [...secretKeys].map((key) => [
        key,
        Boolean(body.secrets[key]) || before.secretsSet[key] === true,
      ]),
    ),
  };
}

/** One environment variable typed into the add-server dialog. */
export type EnvRow = {
  id: number;
  key: string;
  value: string;
  secret: boolean;
};

/** The rows that are filled in; a row without a key was never used. */
export function filledEnvRows(rows: readonly EnvRow[]): EnvRow[] {
  return rows
    .map((row) => ({ ...row, key: row.key.trim() }))
    .filter((row) => row.key !== "");
}

/** The problem of each row, by row id: a value without a key, a bad or repeated key. */
export function envRowProblems(
  rows: readonly EnvRow[],
): Record<number, EnvKeyProblem> {
  const seen: string[] = [];
  const problems: Record<number, EnvKeyProblem> = {};
  for (const row of rows) {
    if (row.key.trim() === "" && row.value !== "") problems[row.id] = "empty";
  }
  for (const row of filledEnvRows(rows)) {
    const problem = envKeyProblem(row.key, seen);
    if (problem) problems[row.id] = problem;
    else seen.push(row.key);
  }
  return problems;
}

/** The config body for the rows of a server just created. */
export function envRowsToSave(rows: readonly EnvRow[]): ConfigSaveBody {
  const filled = filledEnvRows(rows);
  const values = Object.fromEntries(filled.map((row) => [row.key, row.value]));
  return configToSave(
    filled.map((row) =>
      newEnvField({
        key: row.key,
        label: "",
        required: false,
        secret: row.secret,
      }),
    ),
    (key) => values[key] ?? "",
    Object.fromEntries(
      filled.filter((row) => row.secret).map((row) => [row.key, row.value]),
    ),
  );
}
