/**
 * #2574 (ADR 0425, D2) — the data an uninstalled plugin left behind.
 *
 * Mirrors `middleware/src/routes/pluginData.ts` and the types it answers with
 * (`platform/pluginDataInventory.ts`, `pluginDataAttribution.ts`,
 * `pluginDataMemory.ts`, `pluginDataService.ts`, `pluginDataPurge.ts`).
 */
import { ApiError } from "@/lib/core/api";

const BASE = "/bot-api/v1/admin/runtime/plugin-data";

export type RelationKind =
  "table" | "partitioned_table" | "view" | "materialized_view" | "sequence";

export interface CountedRelation {
  name: string;
  kind: RelationKind;
  /** `null` for views and sequences, or when unknown. */
  rows: number | null;
  /** `rows` is the planner's estimate, shown with „≈“. */
  estimated: boolean;
}

/** Which of the plugin's own evidence names a relation (`OwnEvidence` in
 *  `pluginDataAttribution.ts`). `declaration`: only its stored person-data
 *  declaration (ADR 0426 D2, evidence (e)), no migration behind it. */
export type OwnEvidence = "ledger" | "migration" | "declaration";

export interface AttributedRelation extends CountedRelation {
  evidence: OwnEvidence;
}

/** A relation the administrator may include: unattributed under the prefix, or
 *  created by the plugin's own migrations outside it (channel-teams
 *  `teams_question_cards`). Kept unless included. */
export interface IncludableRelation extends CountedRelation {
  /** Other (not installed) known ids whose `plg_<folded>_` prefix this name
   *  also starts with. */
  also_prefix_of: string[];
  /** ADR 0426 — what names it as the plugin's: a migration file (or the
   *  ledger), or only its stored declaration. `null`: no evidence (a name
   *  under the prefix). Absent on kernels before ADR 0426. */
  evidence?: OwnEvidence | null;
}

export type ContestReason =
  "claimed" | "foreign_prefix" | "installed_prefix" | "unreadable_migrations";

export interface ContestedRelation {
  name: string;
  kind: RelationKind;
  /** Why it may be another plugin's. */
  reason: ContestReason;
  /** The other plugins this name may belong to. */
  claimed_by: string[];
}

export interface BlueprintInventory {
  schema: string;
  schema_exists: boolean;
  relations: CountedRelation[];
  roles: string[];
  /** Other known ids folding to the same names: schema and roles then stay. */
  shared_with: string[];
  agents_stay_disabled: boolean;
}

export interface KernelTableInventory {
  name: string;
  rows: number | null;
  estimated: boolean;
  /** Its rows name files in the attachment object store. */
  holds_object_files?: true;
}

export type MemoryTreeKind = "plugin_wide" | "agent_scope" | "claimed_tree";

export interface PluginMemoryTree {
  path: string;
  kind: MemoryTreeKind;
  claim_record?: string;
}

/** `code` is one of the kernel's warning codes (`InventoryWarning` in
 *  `pluginDataInventory.ts`); `file` names a migration file, `name` a
 *  ledger, relation or memory tree. Typed loosely: an unknown code is shown
 *  as a generic note. */
export interface InventoryWarning {
  code: string;
  file?: string;
  name?: string;
}

export interface PluginDataInventory {
  plugin_id: string;
  table_prefix: string;
  installed: boolean;
  package_missing: boolean;
  /** The plugin's ledger table exists (shared schema or its own schema). */
  ledger_present: boolean;
  /** Not every known plugin id could be read: attribution may be short, and
   *  a delete is refused with 503 `plugin_data.known_ids_incomplete`. */
  known_ids_incomplete: boolean;
  relations: AttributedRelation[];
  named_outside_prefix: IncludableRelation[];
  unattributed: IncludableRelation[];
  contested: ContestedRelation[];
  blueprint: BlueprintInventory;
  kernel_tables: KernelTableInventory[];
  memory: PluginMemoryTree[];
  /** The memory store could not be read: memory is neither listed nor
   *  deleted. */
  memory_unavailable: boolean;
  /** ADR 0426 D2 — rows of `plugin_person_data_declarations` the plugin has.
   *  A purge deletes them with the data. Absent on kernels before it. */
  person_data_declarations?: number;
  /** Unattributed (or outside-prefix) relations selected for deletion. */
  include: string[];
  warnings: InventoryWarning[];
}

/** `GET /plugin-data/:id`. The token only when the plugin is not installed. */
export interface PluginDataPreview {
  inventory: PluginDataInventory;
  previewToken?: string;
  previewExpiresAt?: string;
}

/** One row of `GET /plugin-data`: counts only, from planner estimates. */
export interface LeftoverPlugin {
  plugin_id: string;
  package_missing: boolean;
  /** The plugin's ledger table exists. */
  ledger: boolean;
  /** Attributed relations (dropped by a purge). */
  relations: number;
  /** Unattributed relations under the prefix (kept unless included). */
  unattributed: number;
  /** Rows of the attributed, unattributed and blueprint-schema relations. */
  estimated_rows: number;
  /** Always true: the listing never counts exactly. */
  rows_estimated: true;
  /** An blueprint schema or role of the plugin exists. */
  has_blueprint: boolean;
  blueprint_schema: boolean;
  blueprint_roles: number;
  /** Rows in the plugin-owned kernel tables (estimate). */
  owned_rows: number;
  kernel_tables_with_rows: number;
  memory_trees: number;
  /** ADR 0426 D2 — stored person-data declaration rows. Absent on kernels
   *  before it. */
  person_data_declarations?: number;
}

export interface UnknownNamespace {
  kind: "relation" | "schema" | "role";
  name: string;
}

export interface LeftoverListing {
  plugins: LeftoverPlugin[];
  unknown_namespaces: UnknownNamespace[];
}

export interface MemoryDeleteOutcome {
  deleted: string[];
  failed: string[];
}

export interface ObjectDeleteOutcome {
  deleted: number;
  failed: number;
  /** Left in place: the kernel has no object store that deletes. */
  not_deleted: number;
  /** Outside the attachment prefix, or still referenced by a kernel row. */
  skipped: number;
}

export interface PluginDataPurgeResult {
  plugin_id: string;
  dropped: string[];
  emptied_kernel_tables: string[];
  blueprint_dropped: boolean;
  memory: MemoryDeleteOutcome;
  objects: ObjectDeleteOutcome;
  /** No memory store was reachable: the memory trees were not deleted. */
  memory_unavailable?: true;
  /** ADR 0426 D2 — declaration rows deleted with the data. */
  person_data_declarations_deleted?: number;
  followup_audit_failed?: true;
}

export interface PluginDataPurgeRequest {
  /** The plugin id, typed by the administrator. */
  confirm: string;
  previewToken: string;
  include: string[];
}

function itemUrl(pluginId: string): string {
  return `${BASE}/${encodeURIComponent(pluginId)}`;
}

/** The URL of a preview for exactly this selection of unattributed names. */
export function previewUrl(
  pluginId: string,
  include: readonly string[],
): string {
  if (include.length === 0) return itemUrl(pluginId);
  const names = [...new Set(include)].sort().join(",");
  return `${itemUrl(pluginId)}?include=${encodeURIComponent(names)}`;
}

async function request<T>(
  method: "GET" | "DELETE",
  url: string,
  body?: unknown,
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: {
      accept: "application/json",
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ApiError(
      res.status,
      `${method} plugin-data failed: ${String(res.status)}`,
      text,
    );
  }
  return (await res.json()) as T;
}

export function listPluginData(): Promise<LeftoverListing> {
  return request<LeftoverListing>("GET", BASE);
}

export function getPluginData(
  pluginId: string,
  include: readonly string[] = [],
): Promise<PluginDataPreview> {
  return request<PluginDataPreview>("GET", previewUrl(pluginId, include));
}

export function deletePluginData(
  pluginId: string,
  body: PluginDataPurgeRequest,
): Promise<PluginDataPurgeResult> {
  return request<PluginDataPurgeResult>("DELETE", itemUrl(pluginId), {
    confirm: body.confirm,
    previewToken: body.previewToken,
    include: [...new Set(body.include)].sort(),
  });
}
