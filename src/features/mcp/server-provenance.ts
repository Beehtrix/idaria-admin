/**
 * ADR 0418 — where a connected server came from: a checked Hub entry of the
 * curated catalogue, a hit of an MCP source, or an address typed by hand.
 */
import type { CatalogServer } from "./catalog/catalog-api";

export type ServerProvenance = "hub" | "mcp_source" | "manual";

export function serverProvenance(
  server: Pick<CatalogServer, "catalogId" | "source" | "mcpSourceId">,
): ServerProvenance {
  if (server.catalogId) return "hub";
  if (server.source === "marketplace" || server.mcpSourceId) {
    return "mcp_source";
  }
  return "manual";
}
