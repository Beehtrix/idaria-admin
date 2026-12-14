"use client";

import { useTranslations } from "next-intl";

import {
  Code,
  Icon,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
} from "@/components/ui";

import { type McpDependency, mcpDependencyRows } from "./mcp-dependencies";

/**
 * ADR 0418 — the manifest's MCP dependencies: per catalogue entry the tools
 * the plugin asks to call. Nothing when there are none.
 */
export function McpDependencies({
  dependencies,
}: {
  dependencies: readonly McpDependency[];
}) {
  const t = useTranslations("plugins");
  if (dependencies.length === 0) return null;
  return (
    <div className="flex min-w-0 items-start justify-start gap-10">
      <span className="mt-1 flex">
        <Icon name="plug" size={14} className="text-meta" />
      </span>
      <Stack gap={4} className="min-w-0 text-14 text-text">
        <span>{t("mcp_dependency.line", { count: dependencies.length })}</span>
        {dependencies.map((dependency) => (
          <span key={dependency.catalog_id} className="flex flex-wrap gap-6">
            <Code size={12} color="text">
              {dependency.catalog_id}
            </Code>
            {dependency.tools.map((tool) => (
              <Code key={tool} size={12}>
                {tool}
              </Code>
            ))}
          </span>
        ))}
      </Stack>
    </div>
  );
}

/** ADR 0418 — the grants view: declared MCP dependencies, granted tools per
 *  server and what is missing, with the way to the catalogue wizard. */
export function McpGrantsSection({
  view,
}: {
  view: Parameters<typeof mcpDependencyRows>[0];
}) {
  const t = useTranslations("plugins");
  const rows = mcpDependencyRows(view);
  if (rows.length === 0) return null;
  return (
    <Stack gap={8}>
      <span className="text-13 font-medium text-meta">
        {t("mcp_dependency.grants_title")}
      </span>
      <TableScroll>
        <Table>
          <thead>
            <tr>
              <Th>{t("mcp_dependency.col_service")}</Th>
              <Th>{t("mcp_dependency.col_requested")}</Th>
              <Th>{t("mcp_dependency.col_granted")}</Th>
              <Th>{t("mcp_dependency.col_state")}</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.catalogId}>
                <Td strong>
                  <Code size={13} color="text">
                    {row.catalogId}
                  </Code>
                </Td>
                <Td>
                  <span className="font-mono text-12 text-text">
                    {row.requested.join(", ") || "–"}
                  </span>
                </Td>
                <Td>
                  {row.granted.length === 0
                    ? "–"
                    : row.granted.map((grant) => (
                        <span key={grant.serverId} className="block">
                          <Code size={12}>{grant.serverId}</Code>{" "}
                          <span className="font-mono text-12 text-meta">
                            {grant.tools.join(", ")}
                          </span>
                        </span>
                      ))}
                </Td>
                <Td>
                  {row.action === null ? (
                    <Status tone="ok">{t("mcp_dependency.complete")}</Status>
                  ) : (
                    <Stack gap={4}>
                      <Status tone="warn">
                        {row.action.kind === "connect"
                          ? t("mcp_dependency.not_connected")
                          : t("mcp_dependency.missing", {
                              count: row.missing.length,
                            })}
                      </Status>
                      {row.missing.length > 0 && (
                        <span className="font-mono text-12 text-meta">
                          {row.missing.join(", ")}
                        </span>
                      )}
                      <TextLink href={row.action.href}>
                        {row.action.kind === "connect"
                          ? t("mcp_dependency.connect")
                          : t("mcp_dependency.grant")}
                      </TextLink>
                    </Stack>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Stack>
  );
}
