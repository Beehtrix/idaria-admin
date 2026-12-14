/** Test fixture: an empty inventory of plugin `p`, patched per case. */
import type { PluginDataInventory } from "./plugin-data-api";

export function inventory(
  patch: Partial<PluginDataInventory> = {},
): PluginDataInventory {
  return {
    plugin_id: "p",
    table_prefix: "plg_p_",
    installed: false,
    package_missing: false,
    ledger_present: false,
    known_ids_incomplete: false,
    relations: [],
    named_outside_prefix: [],
    unattributed: [],
    contested: [],
    blueprint: {
      schema: "plg_p",
      schema_exists: false,
      relations: [],
      roles: [],
      shared_with: [],
      agents_stay_disabled: false,
    },
    kernel_tables: [],
    memory: [],
    memory_unavailable: false,
    include: [],
    warnings: [],
    ...patch,
  };
}
