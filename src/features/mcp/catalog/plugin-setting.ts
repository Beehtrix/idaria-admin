/**
 * ADR 0418 — setting type `mcp_server`: a plugin names the catalog entry it
 * needs (`catalog_id`), the administrator picks one of the connected servers of
 * that entry. Nobody types a server id.
 */
import {
  getStorePlugin,
  listInstalledSecretKeys,
  patchInstalledSecrets,
} from "@/lib/core/api";

import type { CatalogServer } from "./catalog-api";

export const MCP_SERVER_FIELD = "mcp_server";

/** Installed and install-time setup fields share these two members. */
export type SettingField = { key: string; type: string };

export function isMcpServerField(field: SettingField): boolean {
  return field.type === MCP_SERVER_FIELD;
}

export function fieldCatalogId(field: SettingField): string | undefined {
  const value = (field as SettingField & { catalog_id?: unknown }).catalog_id;
  return typeof value === "string" && value ? value : undefined;
}

/**
 * Connected servers that may fill the field: the same catalog entry when the
 * field names one, else any connected server, as the kernel accepts.
 */
export function serversForField(
  field: SettingField,
  servers: readonly CatalogServer[],
): CatalogServer[] {
  const catalogId = fieldCatalogId(field);
  return catalogId
    ? servers.filter((server) => server.catalogId === catalogId)
    : [...servers];
}

/** What filling the plugin's `mcp_server` settings with a server means. */
export type SettingPlan = {
  /** Empty fields: filled without asking. */
  fill: string[];
  /** Fields that already name this server. */
  unchanged: string[];
  /** Fields that name another server: replaced only after asking. */
  replace: { key: string; current: string }[];
};

/**
 * Reads the plugin's `mcp_server` fields for this catalog entry and their
 * stored values. Nothing is written.
 */
export async function planPluginServerSetting(
  pluginId: string,
  catalogId: string,
  serverId: string,
): Promise<SettingPlan> {
  const detail = await getStorePlugin(pluginId);
  const keys = detail.plugin.setup_fields
    .filter(
      (field) => isMcpServerField(field) && fieldCatalogId(field) === catalogId,
    )
    .map((field) => field.key);
  if (keys.length === 0) return { fill: [], unchanged: [], replace: [] };
  const stored = (await listInstalledSecretKeys(pluginId)).config_values ?? {};
  const plan: SettingPlan = { fill: [], unchanged: [], replace: [] };
  for (const key of keys) {
    const current = (stored[key] ?? "").trim();
    if (current === "") plan.fill.push(key);
    else if (current === serverId) plan.unchanged.push(key);
    else plan.replace.push({ key, current });
  }
  return plan;
}

/** The keys a plan writes; replacements only with the administrator's yes. */
export function settingKeysToWrite(
  plan: SettingPlan,
  replace: boolean,
): string[] {
  return [
    ...plan.fill,
    ...(replace ? plan.replace.map((item) => item.key) : []),
  ];
}

/** Writes the server into the given fields. Nothing to write: no request. */
export async function writePluginServerSetting(
  pluginId: string,
  keys: readonly string[],
  serverId: string,
): Promise<string[]> {
  if (keys.length === 0) return [];
  await patchInstalledSecrets(pluginId, {
    set: Object.fromEntries(keys.map((key) => [key, serverId])),
  });
  return [...keys];
}

/**
 * Fills every empty `mcp_server` field of the plugin that names this catalog
 * entry. A field that names another server is left alone (the wizard asks
 * first). Returns the keys it set.
 */
export async function fillPluginServerSetting(
  pluginId: string,
  catalogId: string,
  serverId: string,
): Promise<string[]> {
  const plan = await planPluginServerSetting(pluginId, catalogId, serverId);
  return writePluginServerSetting(
    pluginId,
    settingKeysToWrite(plan, false),
    serverId,
  );
}
