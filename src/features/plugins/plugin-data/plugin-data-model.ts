/**
 * #2574 (ADR 0425) — pure rules for the plugin-data screens: what an
 * inventory sums up to, what a purge would delete, and which localized text
 * stands for a stable error code of the kernel.
 */
import { ApiError } from "@/lib/core/api";

import type {
  IncludableRelation,
  KernelTableInventory,
  PluginDataInventory,
} from "./plugin-data-api";

/** Codes of `routes/pluginData.ts` (and `pluginDataPurge.ts`), without the
 *  `plugin_data.` prefix. Each has a text under `error.<code>`. */
export const PLUGIN_DATA_ERROR_CODES = [
  "audit_failed",
  "audit_unavailable",
  "busy",
  "confirm_mismatch",
  "database_rights_missing",
  "declarations_pending",
  "dependent_objects",
  "include_invalid",
  "installed",
  "inventory_changed",
  "invalid_body",
  "invalid_id",
  "known_ids_incomplete",
  "other_plugin_installed",
  "outcome_unknown",
  "preview_invalid",
  "purge_failed",
  "read_failed",
  "sql_granted",
  "timeout",
  "unavailable",
] as const;

export type PluginDataErrorCode = (typeof PLUGIN_DATA_ERROR_CODES)[number];

const PREFIX = "plugin_data.";
const KNOWN: ReadonlySet<string> = new Set(PLUGIN_DATA_ERROR_CODES);

/** Refusals a fresh preview resolves: the button reloads it. A preview reads
 *  the known ids again, so it also shows whether they are complete now. */
const RELOADABLE: ReadonlySet<PluginDataErrorCode> = new Set([
  "declarations_pending",
  "inventory_changed",
  "known_ids_incomplete",
  "preview_invalid",
  "include_invalid",
  "other_plugin_installed",
]);

/** The known code of a refusal, else `null` (shown as a generic failure). */
export function pluginDataErrorCode(
  error: unknown,
): PluginDataErrorCode | null {
  if (!(error instanceof ApiError) || !error.code?.startsWith(PREFIX)) {
    return null;
  }
  const code = error.code.slice(PREFIX.length);
  return KNOWN.has(code) ? (code as PluginDataErrorCode) : null;
}

export function offersReload(code: PluginDataErrorCode | null): boolean {
  return code !== null && RELOADABLE.has(code);
}

/** The delete may have run: reload and look, never „nothing deleted“. */
export function outcomeUnknown(code: PluginDataErrorCode | null): boolean {
  return code === "outcome_unknown";
}

/** Relations the administrator may include one by one (`includableOf`). */
export function selectableOf(inv: PluginDataInventory): IncludableRelation[] {
  return [...inv.unattributed, ...inv.named_outside_prefix];
}

/** Warning codes of the inventory with a text under `warning.<code>`. */
export const INVENTORY_WARNING_CODES: ReadonlySet<string> = new Set([
  "blueprint_name_shared",
  "declarations_pending",
  "kernel_relation_named",
  "known_ids_incomplete",
  "ledger_unreadable",
  "memory_tree_invalid",
  "memory_unavailable",
  "migration_not_sql",
  "migration_too_large",
  "migration_unparsed",
  "migrations_unreadable",
]);

const EVIDENCE: ReadonlySet<string> = new Set([
  "declaration",
  "ledger",
  "migration",
]);

/** The text key for what names a relation as the plugin's; `null` when
 *  nothing does (or the kernel predates ADR 0426 and does not say). */
export function evidenceKey(
  evidence: string | null | undefined,
): string | null {
  if (!evidence) return null;
  return EVIDENCE.has(evidence)
    ? `relations.evidence_${evidence}`
    : "relations.evidence_unknown";
}

/** Stored person-data declaration rows a purge deletes (ADR 0426 D2). */
export function declarationRows(inv: PluginDataInventory): number {
  return inv.person_data_declarations ?? 0;
}

const TABLE_KINDS: ReadonlySet<string> = new Set([
  "table",
  "partitioned_table",
]);

type Counted = Pick<IncludableRelation, "rows" | "estimated"> & {
  kind?: string;
};

/** One short sum of what a plugin keeps or would lose. */
export interface DataSummary {
  tables: number;
  rows: number;
  /** At least one count is the planner's estimate or unknown. */
  estimated: boolean;
  blueprintSchema: string | null;
  /** Plugin-owned kernel tables that hold rows. */
  kernelTables: number;
  memoryTrees: number;
  objectFiles: boolean;
}

function sumRows(relations: readonly Counted[]): {
  rows: number;
  estimated: boolean;
} {
  return relations.reduce<{ rows: number; estimated: boolean }>(
    (acc, r) => ({
      rows: acc.rows + (r.rows ?? 0),
      estimated: acc.estimated || r.estimated || r.rows === null,
    }),
    { rows: 0, estimated: false },
  );
}

function holdsRows(table: Pick<KernelTableInventory, "rows">): boolean {
  return table.rows === null || table.rows > 0;
}

export function isEmptySummary(summary: DataSummary): boolean {
  return (
    summary.tables === 0 &&
    summary.blueprintSchema === null &&
    summary.kernelTables === 0 &&
    summary.memoryTrees === 0
  );
}

/** Everything that stays after an uninstall, contested names aside. */
export function summarizeInventory(inv: PluginDataInventory): DataSummary {
  const tables = [...inv.relations, ...selectableOf(inv)].filter((r) =>
    TABLE_KINDS.has(r.kind),
  );
  const kernel = inv.kernel_tables.filter(holdsRows);
  return {
    tables: tables.length,
    ...sumRows(tables),
    blueprintSchema: inv.blueprint.schema_exists ? inv.blueprint.schema : null,
    kernelTables: kernel.length,
    memoryTrees: inv.memory.length,
    objectFiles: kernel.some((t) => t.holds_object_files === true),
  };
}

/** Whether the blueprint schema and roles are this plugin's to drop
 *  (`dropsBlueprint` in `pluginDataInventory.ts`). */
export function dropsBlueprint(inv: PluginDataInventory): boolean {
  return (
    inv.blueprint.shared_with.length === 0 &&
    (inv.blueprint.schema_exists || inv.blueprint.roles.length > 0)
  );
}

/** Why the kernel would refuse a delete of this preview outright, if it
 *  would: not every known id could be read (503), or the plugin's newest
 *  person-data declaration is not stored yet (409, ADR 0426 D2). */
export function purgeBlock(
  inv: PluginDataInventory,
): "known_ids_incomplete" | "declarations_pending" | null {
  if (inv.known_ids_incomplete) return "known_ids_incomplete";
  return inv.warnings.some((w) => w.code === "declarations_pending")
    ? "declarations_pending"
    : null;
}

/** Whether a purge of this selection would delete anything at all. */
export function hasDeletable(inv: PluginDataInventory): boolean {
  return (
    inv.relations.length > 0 ||
    inv.include.length > 0 ||
    dropsBlueprint(inv) ||
    inv.kernel_tables.some(holdsRows) ||
    inv.memory.length > 0 ||
    declarationRows(inv) > 0
  );
}

/** Whether the inventory lists anything, deletable or not. Covers what the
 *  kernel lists as leftover (`hasLeftoverData`), plus what it never drops. */
export function hasAnyData(inv: PluginDataInventory): boolean {
  return (
    inv.relations.length > 0 ||
    inv.ledger_present ||
    selectableOf(inv).length > 0 ||
    inv.contested.length > 0 ||
    inv.blueprint.schema_exists ||
    inv.blueprint.roles.length > 0 ||
    inv.kernel_tables.some(holdsRows) ||
    inv.memory.length > 0 ||
    declarationRows(inv) > 0
  );
}

/** `include` with one name switched on or off, sorted like the kernel. */
export function toggledInclude(
  include: readonly string[],
  name: string,
  on: boolean,
): string[] {
  const rest = include.filter((n) => n !== name);
  return (on ? [...rest, name] : rest).sort();
}

/** The preview answers for the selection the screen asks for. */
export function previewMatches(
  inv: PluginDataInventory,
  include: readonly string[],
): boolean {
  const asked = [...new Set(include)].sort();
  return (
    inv.include.length === asked.length &&
    inv.include.every((name, i) => name === asked[i])
  );
}

/** The confirmation gate: the typed text is exactly the plugin id. */
export function confirmMatches(typed: string, pluginId: string): boolean {
  return typed.length > 0 && typed === pluginId;
}
