/**
 * ADR 0418 — the curated MCP services a plugin declares (`mcp_dependencies`)
 * and, in the grants view, what it holds and what is still missing. Read
 * tolerantly: an older kernel sends none of these fields.
 */
import { catalogWizardHref } from "@/features/mcp/catalog/mcp-server-select";

export type McpDependency = { catalog_id: string; tools: string[] };

/** The declared dependencies of a store plugin or a grants view. */
export function mcpDependenciesOf(source: unknown): McpDependency[] {
  if (typeof source !== "object" || source === null) return [];
  const list = (source as { mcp_dependencies?: unknown }).mcp_dependencies;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return [];
    const { catalog_id: id, tools } = entry as Record<string, unknown>;
    if (typeof id !== "string" || !id) return [];
    return [
      {
        catalog_id: id,
        tools: Array.isArray(tools)
          ? tools.filter((tool): tool is string => typeof tool === "string")
          : [],
      },
    ];
  });
}

export type McpDependencyRow = {
  catalogId: string;
  requested: string[];
  /** Tools granted per connected server of this entry. */
  granted: { serverId: string; tools: string[] }[];
  /** Requested tools the administrator has not granted. */
  missing: string[];
  /** `connect`: no server of the entry is connected; `grant`: tools missing. */
  action: { kind: "connect" | "grant"; href: string } | null;
};

type View = {
  declared?: unknown;
  granted?: object;
  missing?: unknown;
};

/** One row per declared dependency of the grants view. */
export function mcpDependencyRows(view: View): McpDependencyRow[] {
  const mcpTools = (view.granted as { mcp_tools?: unknown } | undefined)
    ?.mcp_tools;
  const grants = Array.isArray(mcpTools)
    ? (mcpTools as {
        server_id?: unknown;
        catalog_id?: unknown;
        tools?: unknown;
      }[])
    : [];
  const missing = Array.isArray(view.missing)
    ? (view.missing as {
        kind?: unknown;
        catalog_id?: unknown;
        server_id?: unknown;
        tools?: unknown;
      }[])
    : [];
  return mcpDependenciesOf(view.declared).map((dependency) => {
    const granted = grants
      .filter((grant) => grant.catalog_id === dependency.catalog_id)
      .flatMap((grant) =>
        typeof grant.server_id === "string"
          ? [
              {
                serverId: grant.server_id,
                tools: Array.isArray(grant.tools)
                  ? (grant.tools as unknown[]).filter(
                      (tool): tool is string => typeof tool === "string",
                    )
                  : [],
              },
            ]
          : [],
      );
    const gap = missing.find(
      (item) =>
        item.kind === "mcp_tools" && item.catalog_id === dependency.catalog_id,
    );
    const missingTools = Array.isArray(gap?.tools)
      ? (gap.tools as unknown[]).filter(
          (tool): tool is string => typeof tool === "string",
        )
      : [];
    const serverId =
      typeof gap?.server_id === "string" ? gap.server_id : undefined;
    return {
      catalogId: dependency.catalog_id,
      requested: dependency.tools,
      granted,
      missing: missingTools,
      action: !gap
        ? null
        : serverId
          ? {
              kind: "grant",
              href: `/capabilities/mcp?server=${encodeURIComponent(serverId)}`,
            }
          : { kind: "connect", href: catalogWizardHref(dependency.catalog_id) },
    };
  });
}
