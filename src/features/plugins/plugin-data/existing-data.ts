/**
 * #2574 (ADR 0425, D4) — a first SQL grant over data an earlier installation
 * left is refused with 409 `runtime.sql_existing_data` and a summary (names
 * and counts, never row data). The administrator adopts the data explicitly.
 *
 * Mirrors `sqlDataSummary` in `middleware/src/platform/pluginDataInventory.ts`.
 */
import type { MissingGrant } from "@/lib/core/api";
import { ApiError } from "@/lib/core/api";
import type { InstallMissingGrant } from "@/lib/core/store-types";

import type { RelationKind } from "./plugin-data-api";
import type { DataSummary } from "./plugin-data-model";

export const EXISTING_DATA_CODE = "runtime.sql_existing_data";
export const EXISTING_DATA_UNREADABLE_CODE =
  "runtime.sql_existing_data_unreadable";

interface SummaryRelation {
  name: string;
  kind: RelationKind;
  rows: number | null;
  estimated: boolean;
}

/** `existing_data` of the 409. `relations` holds every relation the grant
 *  would attach to: attributed, unattributed and named outside the prefix,
 *  without those that may be an installed plugin's. */
export interface ExistingDataSummary {
  relations: SummaryRelation[];
  blueprint_schema: string | null;
  blueprint_relations: number;
  blueprint_roles: string[];
  kernel_tables: { name: string; rows: number | null; estimated: boolean }[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function relationsOf(value: unknown): SummaryRelation[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (r): r is SummaryRelation => isRecord(r) && typeof r["name"] === "string",
  );
}

/** The summary of a 409 `runtime.sql_existing_data`, else `null`. */
export function existingDataOf(error: unknown): ExistingDataSummary | null {
  if (
    !(error instanceof ApiError) ||
    error.status !== 409 ||
    error.code !== EXISTING_DATA_CODE
  ) {
    return null;
  }
  let body: unknown;
  try {
    body = JSON.parse(error.body);
  } catch {
    body = null;
  }
  const raw = isRecord(body) ? body["existing_data"] : undefined;
  const summary = isRecord(raw) ? raw : {};
  const schema = summary["blueprint_schema"];
  const roles = summary["blueprint_roles"];
  const count = summary["blueprint_relations"];
  return {
    relations: relationsOf(summary["relations"]),
    blueprint_schema: typeof schema === "string" ? schema : null,
    blueprint_relations: typeof count === "number" ? count : 0,
    blueprint_roles: Array.isArray(roles)
      ? roles.filter((r): r is string => typeof r === "string")
      : [],
    kernel_tables: relationsOf(summary["kernel_tables"]),
  };
}

const TABLE_KINDS: ReadonlySet<string> = new Set([
  "table",
  "partitioned_table",
]);

/** The same short sum the uninstall dialog shows, for the SQL part only. */
export function summarizeExistingData(
  summary: ExistingDataSummary,
): DataSummary {
  const tables = summary.relations.filter((r) => TABLE_KINDS.has(r.kind));
  const kernel = summary.kernel_tables.filter(
    (t) => t.rows === null || t.rows > 0,
  );
  return {
    tables: tables.length,
    rows: tables.reduce((sum, r) => sum + (r.rows ?? 0), 0),
    estimated: tables.some((r) => r.estimated || r.rows === null),
    blueprintSchema: summary.blueprint_schema,
    kernelTables: kernel.length,
    memoryTrees: 0,
    objectFiles: false,
  };
}

/**
 * The grant body, plus `adopt_existing_data: true` only when the administrator
 * ticked the box after the kernel reported old data and SQL is still asked.
 */
export function withAdoption<T extends { sql?: boolean }>(
  payload: T,
  adopt: boolean,
): T & { adopt_existing_data?: true } {
  return adopt && payload.sql === true
    ? { ...payload, adopt_existing_data: true }
    : payload;
}

/** The install job noted old data behind the missing SQL grant. */
export function hasExistingDataHint(
  missing: readonly (MissingGrant | InstallMissingGrant)[] | undefined,
): boolean {
  return (missing ?? []).some(
    (grant) => grant.kind === "sql" && grant.existing_data === true,
  );
}
