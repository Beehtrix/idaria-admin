"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Hint,
  Pane,
  Skeleton,
  Stack,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import { listMcpServers, type McpServerNode } from "@/lib/core/agent-builder";
import { type AgentGrantsDto, getAgentGrants } from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import { useErrorText } from "../shared/use-error-text";
import { McpServerEditor } from "./mcp-server-editor";

/** Top-level grants only: helper rows stay read-only below. */
function grantedByServer(grants: AgentGrantsDto | undefined) {
  const map = new Map<string, Set<string>>();
  for (const grant of grants?.tool_grants ?? []) {
    if (
      grant.tool_kind !== "mcp" ||
      grant.mcp_server_id === null ||
      grant.helper_id !== null
    ) {
      continue;
    }
    const set = map.get(grant.mcp_server_id) ?? new Set<string>();
    set.add(grant.tool_ref);
    map.set(grant.mcp_server_id, set);
  }
  return map;
}

function ServerLink({
  server,
  granted,
  active,
  onSelect,
}: {
  server: McpServerNode;
  granted: number;
  active: boolean;
  onSelect: () => void;
}) {
  const t = useTranslations("agents");
  const disabled = server.status !== "enabled";
  const signInMode = t(
    server.signInMode === "per_user"
      ? "mcp.sign_in_mode.mode_per_user"
      : "mcp.sign_in_mode.mode_service",
  );
  const line = disabled
    ? t("tool.server_disabled", { count: granted })
    : granted > 0
      ? t("tool.server_granted", {
          granted,
          total: server.discoveredTools.length,
          signInMode,
        })
      : t("tool.server_unassigned", { signInMode });

  return (
    <button
      type="button"
      aria-current={active}
      onClick={onSelect}
      className={cn(
        "flex cursor-pointer flex-col gap-2 rounded-control border px-12 py-10 text-left",
        active ? "border-line bg-lit" : "border-transparent bg-transparent",
        disabled ? "opacity-[.55]" : "opacity-[1]",
      )}
    >
      <span
        className={cn(
          "text-14",
          active ? "font-medium text-ink" : "font-normal text-text",
        )}
      >
        {server.name}
      </span>
      <span className="text-12 text-meta">{line}</span>
    </button>
  );
}

/** `2026-10-30 14:02`, local time. */
function epoch(value: string): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function GrantsPane({
  grants,
  onRefresh,
}: {
  grants: AgentGrantsDto;
  onRefresh: () => void;
}) {
  const t = useTranslations("agents");
  const format = useFormatter();
  const when = (value: string) =>
    format.dateTime(new Date(value), {
      dateStyle: "short",
      timeStyle: "short",
    });

  return (
    <>
      <Pane
        flush
        title={t("tool.grants_title")}
        description={
          grants.grant_epoch
            ? t("tool.grants_epoch", { epoch: when(grants.grant_epoch) })
            : t("tool.grants_hint")
        }
        actions={
          <Button size={32} variant="ghost" icon="refresh" onClick={onRefresh}>
            {t("grant.refresh")}
          </Button>
        }
      >
        {grants.tool_grants.length === 0 ? (
          <div className="p-18">
            <Hint>{t("grant.empty")}</Hint>
          </div>
        ) : (
          <TableScroll>
            <Table rowHeight={44}>
              <thead>
                <tr>
                  <Th>{t("tool.kind")}</Th>
                  <Th>{t("tool.tool")}</Th>
                  <Th>{t("tool.server")}</Th>
                  <Th>{t("tool.epoch")}</Th>
                </tr>
              </thead>
              <tbody>
                {grants.tool_grants.map((grant) => (
                  <tr key={grant.id}>
                    <Td strong>{t(`grant.kind.${grant.tool_kind}`)}</Td>
                    <Td>
                      <Code size={13}>{grant.tool_ref}</Code>
                    </Td>
                    <Td>
                      {grant.tool_kind === "native"
                        ? "–"
                        : (grant.server_name ?? t("grant.server_removed"))}
                    </Td>
                    <Td>
                      <Code size={13} color="text">
                        {grant.grant_epoch
                          ? epoch(grant.grant_epoch)
                          : t("grant.epoch_never")}
                      </Code>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        )}
      </Pane>
      <Pane flush title={t("grant.plugin_heading")}>
        {grants.plugin_mcp_grants.length === 0 ? (
          <div className="p-18">
            <Hint>{t("grant.plugin_empty")}</Hint>
          </div>
        ) : (
          <TableScroll>
            <Table rowHeight={44}>
              <thead>
                <tr>
                  <Th>{t("tool.plugin")}</Th>
                  <Th>{t("tool.server")}</Th>
                  <Th>{t("tool.granted")}</Th>
                </tr>
              </thead>
              <tbody>
                {grants.plugin_mcp_grants.map((grant) => (
                  <tr key={`${grant.plugin_id}:${grant.mcp_server_id}`}>
                    <Td strong>
                      <Code size={13}>{grant.plugin_id}</Code>
                    </Td>
                    <Td>{grant.server_name ?? t("grant.server_removed")}</Td>
                    <Td>
                      {t("grant.granted_meta", {
                        who: grant.granted_by,
                        date: when(grant.granted_at),
                      })}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        )}
      </Pane>
    </>
  );
}

export function ToolsTab({ slug }: { slug: string }) {
  const t = useTranslations("agents");
  const errorText = useErrorText("grant.errors");
  const servers = useResource(() => listMcpServers(), []);
  const grants = useResource(() => getAgentGrants(slug), [slug]);
  const [chosen, setChosen] = useState<string | null>(null);

  const granted = useMemo(() => grantedByServer(grants.data), [grants.data]);
  const visible = useMemo(
    () =>
      (servers.data?.servers ?? []).filter(
        (server) =>
          server.status === "enabled" ||
          (granted.get(server.id)?.size ?? 0) > 0,
      ),
    [servers.data, granted],
  );
  const server = visible.find((item) => item.id === chosen) ?? visible[0];

  async function refresh() {
    await Promise.all([servers.reload(), grants.reload()]);
  }

  const grantSet = server
    ? (granted.get(server.id) ?? new Set<string>())
    : null;

  return (
    <Stack gap={24}>
      {servers.error !== undefined && !servers.data ? (
        <ErrorBlock
          title={t("mcp.heading")}
          error={servers.error}
          what={t("mcp.load_error", {
            detail: servers.error instanceof Error ? servers.error.message : "",
          })}
          onRetry={() => void servers.reload()}
        />
      ) : !servers.data || (!grants.data && grants.loading) ? (
        <Skeleton height={320} />
      ) : (
        <div className="grid grid-cols-[260px_minmax(0,1fr)] items-start gap-20">
          <Pane flush title={t("mcp.heading")}>
            <div className="flex flex-col gap-4 p-8">
              {visible.length === 0 ? (
                <div className="p-8">
                  <Hint>{t("tool.empty")}</Hint>
                </div>
              ) : (
                visible.map((item) => (
                  <ServerLink
                    key={item.id}
                    server={item}
                    granted={granted.get(item.id)?.size ?? 0}
                    active={item.id === server?.id}
                    onSelect={() => setChosen(item.id)}
                  />
                ))
              )}
            </div>
          </Pane>
          {server && grantSet && (
            <McpServerEditor
              key={`${server.id}:${[...grantSet].sort().join(",")}`}
              slug={slug}
              server={server}
              granted={grantSet}
              onChanged={refresh}
            />
          )}
        </div>
      )}
      {grants.error !== undefined && !grants.data ? (
        <ErrorBlock
          title={t("tool.grants_title")}
          what={errorText(grants.error)}
          error={grants.error}
          onRetry={() => void grants.reload()}
        />
      ) : (
        grants.data && (
          <GrantsPane
            grants={grants.data}
            onRefresh={() => void grants.reload()}
          />
        )
      )}
    </Stack>
  );
}
