/**
 * ADR 0418 — curated MCP catalog, connect from the catalog, catalog test and
 * plugin grants with a tool list. Every refusal is the kernel's; the UI only
 * shows it.
 */
import type { McpServerNode } from "@/lib/core/agent-builder";
import { callJson } from "@/lib/core/agents";
import { ApiError, listStorePlugins } from "@/lib/core/api";

export type CatalogAuth = { kind: "oauth"; issuer: string } | { kind: "none" };

export type CatalogEntry = {
  catalogId: string;
  name: string;
  serverName: string;
  description: string | null;
  endpoint: string;
  aliases: string[];
  vendor: string | null;
  vendorVerified: boolean;
  auth: CatalogAuth;
  recommendedSignInMode: "service" | "per_user";
  recommendedAccess: "plugin_only" | "open";
  tools: { read: string[]; write: string[] };
  testTools: string[];
  plugin: string | null;
  /** `manual`: no catalog entry; the administrator entered the address (B2). */
  origin: "catalog" | "plugin_source" | "manual";
  sourceName: string;
};

export type CatalogCheck = { check: string; ok: boolean; detail?: string };

export type CatalogVerification = {
  verdict: "verified" | "mismatch" | "unavailable";
  checks: CatalogCheck[];
  clientRegistration?: "cimd" | "dcr";
};

export type CatalogListing =
  | { status: "ok"; entries: CatalogEntry[]; unavailableSources: string[] }
  | {
      status: "no_catalog_source" | "catalog_unavailable";
      reason?: string;
      entries: [];
    };

/** A server node with the ADR 0418 fields; absent on older kernels. */
export type CatalogServer = McpServerNode & {
  catalogId?: string | null;
  pluginOnly?: boolean;
};

const ADMIN = "/v1/admin";

export function searchMcpCatalog(query: string): Promise<CatalogListing> {
  const q = query.trim();
  return callJson<CatalogListing>(
    `${ADMIN}/mcp-catalog${q ? `?q=${encodeURIComponent(q)}` : ""}`,
  );
}

export type VerifiedEntry = CatalogVerification & {
  catalogId: string;
  entry: CatalogEntry;
};

export function verifyCatalogEntry(catalogId: string): Promise<VerifiedEntry> {
  return callJson(
    `${ADMIN}/mcp-catalog/${encodeURIComponent(catalogId)}/verify`,
  );
}

export function connectFromCatalog(
  catalogId: string,
): Promise<
  CatalogVerification & { server: CatalogServer; entry: CatalogEntry }
> {
  return callJson(`${ADMIN}/mcp-servers/from-catalog`, {
    method: "POST",
    body: JSON.stringify({ catalogId }),
  });
}

export function setMcpServerPluginOnly(
  serverId: string,
  pluginOnly: boolean,
): Promise<CatalogServer> {
  return callJson(
    `${ADMIN}/mcp-servers/${encodeURIComponent(serverId)}/plugin-only`,
    { method: "PUT", body: JSON.stringify({ pluginOnly }) },
  );
}

export type CatalogTestResult = {
  serverId: string;
  toolName: string;
  result: string;
  ok: boolean;
  status: string;
  durationMs: number;
};

/** Calls one reading test tool of the catalog entry; never a writing one. */
export function testCatalogTool(
  serverId: string,
  toolName: string,
): Promise<CatalogTestResult> {
  return callJson(
    `${ADMIN}/mcp-servers/${encodeURIComponent(serverId)}/catalog-test`,
    { method: "POST", body: JSON.stringify({ toolName }) },
  );
}

export type PluginMcpGrants = {
  /** What the plugin's manifest declares (`declared` in the kernel's view). */
  declared?: {
    mcp_dependencies?: { catalog_id: string; tools: string[] }[];
  };
  granted?: {
    mcp_tools?: { server_id: string; catalog_id: string; tools: string[] }[];
  };
  /** The plugin after the last change: re-activated, failed or idle. */
  state?: "active" | "inactive" | "errored";
  /** The change waits for the next restart to reach the running plugin. */
  restart_pending?: boolean;
  last_activation_error?: string | null;
  /** Revision of the consent on record; sent back as `expected_revision`. */
  revision?: string | null;
};

/** What became of the plugin after its grants were written. */
export type PluginAfterWrite =
  "running" | "errored" | "restart_pending" | "inactive";

/** Only a re-activated, running plugin counts as success. */
export function pluginAfterWrite(view: PluginMcpGrants): PluginAfterWrite {
  if (view.state === "errored") return "errored";
  if (view.restart_pending === true) return "restart_pending";
  if (view.state === "inactive") return "inactive";
  return "running";
}

/** The kernel refused the change: the grants changed since they were read. */
export const GRANTS_REVISION_CONFLICT = "runtime.grants_revision_conflict";

const grantsPath = (pluginId: string) =>
  `/v1/admin/runtime/installed/${encodeURIComponent(pluginId)}/grants`;

export function getPluginMcpGrants(pluginId: string): Promise<PluginMcpGrants> {
  return callJson(grantsPath(pluginId));
}

/**
 * The full tool list per named server; servers not named keep theirs. With
 * the revision of the view the change was made on, a stale view is refused
 * (409 `runtime.grants_revision_conflict`) instead of overwriting newer
 * grants.
 */
export function setPluginMcpTools(
  pluginId: string,
  grants: { server_id: string; tools: string[] }[],
  expectedRevision?: string | null,
): Promise<PluginMcpGrants> {
  return callJson(grantsPath(pluginId), {
    method: "PUT",
    body: JSON.stringify({
      mcp_tools: grants,
      ...(expectedRevision ? { expected_revision: expectedRevision } : {}),
    }),
  });
}

/** True when the catalog vouches for the entry and its metadata checked out. */
export function isCatalogVerified(
  entry: Pick<CatalogEntry, "origin">,
  verdict: CatalogVerification["verdict"] | undefined,
): boolean {
  return entry.origin === "catalog" && verdict === "verified";
}

/** Tools the plugin asks for on this catalog entry. */
export function requestedTools(
  grants: PluginMcpGrants | undefined,
  catalogId: string,
): string[] {
  return (
    grants?.declared?.mcp_dependencies?.find(
      (dependency) => dependency.catalog_id === catalogId,
    )?.tools ?? []
  );
}

/** Tools the plugin holds on this server. */
export function grantedTools(
  grants: PluginMcpGrants | undefined,
  serverId: string,
): string[] {
  return (
    grants?.granted?.mcp_tools?.find((grant) => grant.server_id === serverId)
      ?.tools ?? []
  );
}

/** What an installed plugin tells about a service the catalog cannot name. */
export type ManualHint = {
  /** Plugin whose manifest declares the service (`mcp_dependencies`). */
  plugin: string | null;
  /** Display name for the new server. */
  name: string;
  /** First `servers_hint` of that plugin, or empty. */
  endpoint: string;
  /** The plugin list could not be read, so nothing was prefilled. */
  lookupError?: unknown;
};

type StoreItemWithMcp = {
  id: string;
  name?: string;
  mcp_dependencies?: { catalog_id: string }[];
  permissions_summary?: { mcp_servers_hint?: string[] | null };
};

/**
 * Prefill for entering the address by hand: the plugin that declares the
 * catalog id names the service and, through its manifest hint, the address.
 * Without such a plugin the name is the catalog id and the address is empty.
 */
export async function manualHint(catalogId: string): Promise<ManualHint> {
  const lookup = await listStorePlugins()
    .then((resp) => ({ items: resp.items as unknown as StoreItemWithMcp[] }))
    .catch((error: unknown) => ({ items: [] as StoreItemWithMcp[], error }));
  const plugin = lookup.items.find((item) =>
    item.mcp_dependencies?.some((dep) => dep.catalog_id === catalogId),
  );
  return {
    plugin: plugin?.id ?? null,
    name: plugin?.name ?? catalogId,
    endpoint: plugin?.permissions_summary?.mcp_servers_hint?.[0] ?? "",
    ...("error" in lookup ? { lookupError: lookup.error } : {}),
  };
}

/** Verify refusals after which the administrator may enter the address by hand. */
const MANUAL_FALLBACK_CODES = new Set([
  "catalog_entry_not_found",
  "catalog_unavailable",
  "no_catalog_source",
]);

/**
 * The catalog cannot help (no entry, no catalog, catalog down): offer the
 * address by hand. A metadata mismatch or any other refusal is not a reason
 * to bypass the catalog's check.
 */
export function offersManualFallback(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.code !== null &&
    MANUAL_FALLBACK_CODES.has(error.code)
  );
}

/** Test tools the client calls: only those the entry lists as reading. */
export function readingTestTools(entry: CatalogEntry): string[] {
  const read = new Set(entry.tools.read);
  return entry.testTools.filter((tool) => read.has(tool));
}

/** Who keeps a server from being reserved for plugins (409 body). */
export type ServerHolders = {
  agents: string[];
  workflows: { slug: string; name: string }[];
  helperGrants: number;
  skillBindings: number;
  serverWidePluginGrants: string[];
};

/** The holders named by a 409 `mcp_server_has_other_holders`, else null. */
export function serverHoldersOf(error: unknown): ServerHolders | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code !== "mcp_server_has_other_holders") return null;
  const body = parseBody(error.body);
  return {
    agents: stringList(body.agents),
    workflows: Array.isArray(body.workflows)
      ? body.workflows.flatMap((item: unknown) => {
          const row = item as { slug?: unknown; name?: unknown } | null;
          return typeof row?.slug === "string"
            ? [
                {
                  slug: row.slug,
                  name: typeof row.name === "string" ? row.name : row.slug,
                },
              ]
            : [];
        })
      : [],
    helperGrants: count(body.helperGrants),
    skillBindings: count(body.skillBindings),
    serverWidePluginGrants: stringList(body.serverWidePluginGrants),
  };
}

function parseBody(raw: string): Record<string, unknown> {
  const parsed = ((): unknown => {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  })();
  return parsed && typeof parsed === "object"
    ? (parsed as Record<string, unknown>)
    : {};
}

const stringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;

/**
 * A stand-in entry for a server the administrator connects by hand. It vouches for
 * nothing: no reviewed tools (every tool counts as writing), no test tools
 * beyond the tool list, never reserved for plugins, never "checked".
 */
export function manualEntry(
  catalogId: string,
  hint: ManualHint,
  server: { name: string; endpoint: string },
  known?: CatalogEntry,
): CatalogEntry {
  return {
    catalogId,
    name: server.name,
    serverName: server.name,
    description: null,
    endpoint: server.endpoint,
    aliases: [],
    vendor: null,
    vendorVerified: false,
    auth: known?.auth ?? { kind: "none" },
    recommendedSignInMode: known?.recommendedSignInMode ?? "per_user",
    recommendedAccess: "open",
    tools: { read: [], write: [] },
    testTools: [],
    plugin: known?.plugin ?? hint.plugin,
    origin: "manual",
    sourceName: "",
  };
}
