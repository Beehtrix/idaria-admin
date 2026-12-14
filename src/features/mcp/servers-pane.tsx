"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  EmptyState,
  Hint,
  Menu,
  type MenuItem,
  Pane,
  ScanVerdict,
  Stack,
  Status,
  Switch,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import {
  deleteMcpServer,
  discoverMcpTools,
  getMcpAuthStatus,
  type McpGrantMatrixRow,
  type McpServerNode,
  setMcpServerKgIngest,
  setMcpServerPrivacyBypass,
  setMcpServerStatus,
} from "@/lib/core/agent-builder";
import { type Resource, useResource } from "@/lib/use-resource";

import { McpError } from "./mcp-error";
import {
  type DiscoverNotice,
  discoverNotice,
  isDeprecatedTransport,
  worstTool,
} from "./mcp-lib";
import { refusedEnvKeys } from "./server-config-lib";
import { ServerDetail } from "./server-detail";
import { serverProvenance } from "./server-provenance";
import { ProvenanceMark } from "./server-provenance-mark";

/**
 * Servers that cannot have shown their tools yet: ask whether a login blocks.
 * `undefined` until the answer covers the current servers.
 */
export function useLoginNeeded(
  servers: readonly McpServerNode[] | undefined,
): ReadonlySet<string> | undefined {
  const candidates = (servers ?? []).filter(
    (server) =>
      server.status === "enabled" &&
      server.transport !== "stdio" &&
      server.discoveredTools.length === 0,
  );
  const ids = candidates.map((server) => server.id).join(",");
  const { data } = useResource(
    () =>
      Promise.allSettled(
        candidates.map((server) =>
          getMcpAuthStatus(server.id).then((status) =>
            status.protected && !status.connected ? server.id : null,
          ),
        ),
      ).then((results) => ({
        ids,
        needed: new Set(
          results.flatMap((result) =>
            result.status === "fulfilled" && result.value ? [result.value] : [],
          ),
        ),
      })),
    [ids, servers],
  );
  return data?.ids === ids ? data.needed : undefined;
}

function ServerRow({
  server,
  selected,
  detail,
  busy,
  loginNeeded,
  onSelect,
  onDiscover,
  onToggleStatus,
  onSetMasked,
  onSetKg,
  onDelete,
  onAssign,
}: {
  server: McpServerNode;
  selected: boolean;
  detail: ReactNode;
  busy: string | null;
  loginNeeded: boolean;
  onSelect: () => void;
  onDiscover: () => void;
  onToggleStatus: () => void;
  onSetMasked: (masked: boolean) => void;
  onSetKg: (on: boolean) => void;
  onDelete: () => Promise<unknown>;
  onAssign: () => void;
}) {
  const t = useTranslations("mcp");
  const worst = worstTool(server);
  const enabled = server.status === "enabled";
  const masked = !server.privacyBypass;

  return (
    <Tr selected={selected} detail={detail} muted={!enabled} onClick={onSelect}>
      <Td strong>
        <button
          type="button"
          aria-expanded={selected}
          onClick={(event) => {
            event.stopPropagation();
            onSelect();
          }}
          className="cursor-pointer border-0 bg-transparent p-0 text-left font-medium text-ink"
        >
          {server.name}
        </button>
        <ProvenanceMark
          className="block font-normal"
          provenance={serverProvenance(server)}
        />
      </Td>
      <Td>
        <Code color="text">{server.transport}</Code>
        {isDeprecatedTransport(server) && (
          <Hint className="ml-8">{t("status.deprecated")}</Hint>
        )}
      </Td>
      <Td>
        {busy === `discover:${server.id}` ? (
          <Status tone="rest">{t("status.discovering")}</Status>
        ) : !enabled ? (
          <Status tone="rest">{t("status.disabled")}</Status>
        ) : refusedEnvKeys(server).length > 0 ? (
          <Status tone="warn">{t("status.env_refused")}</Status>
        ) : loginNeeded ? (
          <Status tone="warn">{t("status.needs_auth")}</Status>
        ) : (
          <Status tone="ok">{t("status.enabled")}</Status>
        )}
      </Td>
      <Td>{server.lastDiscoveredAt ? server.discoveredTools.length : "–"}</Td>
      <Td>
        <ScanVerdict
          verdict={worst.verdict}
          acknowledged={worst.acknowledged}
          stale={worst.stale}
        />
      </Td>
      <Td onClick={(event) => event.stopPropagation()}>
        <ConfirmAction
          level={1}
          tone="warn"
          title={t("confirm.unmask_title", { name: server.name })}
          confirmLabel={t("button.unmask")}
          onConfirm={async () => onSetMasked(false)}
          trigger={({ start }) => (
            <Switch
              aria-label={t("column.masked")}
              checked={masked}
              disabled={busy === `privacy:${server.id}`}
              onChange={() => (masked ? start() : onSetMasked(true))}
            />
          )}
        >
          <Hint>{t("confirm.unmask_text")}</Hint>
        </ConfirmAction>
      </Td>
      <Td onClick={(event) => event.stopPropagation()}>
        <Switch
          aria-label={t("column.kg_ingest")}
          checked={Boolean(server.kgIngest)}
          disabled={busy === `kg:${server.id}`}
          onChange={onSetKg}
        />
      </Td>
      <Td onClick={(event) => event.stopPropagation()}>
        <ConfirmAction
          level={2}
          tone="down"
          title={t("confirm.delete_title", { name: server.name })}
          confirmLabel={t("button.delete_server")}
          acknowledgeLabel={t("confirm.delete_acknowledge")}
          onConfirm={onDelete}
          trigger={({ start }) => {
            const items: MenuItem[] = [
              { label: t("button.discover"), onSelect: onDiscover },
              {
                label: enabled ? t("button.disable") : t("button.enable"),
                onSelect: onToggleStatus,
              },
              ...(enabled && server.discoveredTools.length > 0
                ? [{ label: t("button.assign_tools"), onSelect: onAssign }]
                : []),
              { label: t("button.delete"), danger: true, onSelect: start },
            ];
            return (
              <Menu
                items={items}
                label={t("menu.actions_for", { name: server.name })}
              />
            );
          }}
        >
          <Hint>{t("confirm.delete_text")}</Hint>
        </ConfirmAction>
      </Td>
    </Tr>
  );
}

export function ServersPane({
  servers,
  loginNeeded,
  selectedId,
  onSelect,
  onAssign,
  onAdd,
  grants,
  onGrantsChanged,
}: {
  servers: Resource<McpServerNode[]>;
  loginNeeded: ReadonlySet<string> | undefined;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onAssign: (id: string) => void;
  onAdd: () => void;
  grants: readonly McpGrantMatrixRow[] | undefined;
  onGrantsChanged: () => Promise<void>;
}) {
  const t = useTranslations("mcp");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>();
  const [notice, setNotice] = useState<DiscoverNotice | null>(null);

  const act = async (key: string, run: () => Promise<unknown>) => {
    setBusy(key);
    setError(undefined);
    await run()
      .then(servers.reload)
      .catch((cause: unknown) => setError(cause));
    setBusy(null);
  };

  const discover = async (server: McpServerNode) => {
    setBusy(`discover:${server.id}`);
    setError(undefined);
    setNotice(null);
    await discoverMcpTools(server.id)
      .then(servers.reload)
      .catch((cause: unknown) => {
        const asked = discoverNotice(cause, server.id);
        if (asked) {
          setNotice(asked);
          onSelect(server.id);
          return;
        }
        setError(cause);
      });
    setBusy(null);
  };

  if (servers.error && !servers.data) {
    return (
      <McpError
        title={t("error.servers_failed")}
        error={servers.error}
        onRetry={() => void servers.reload()}
      />
    );
  }

  if (servers.data?.length === 0) {
    return (
      <EmptyState
        message={t("empty.no_servers")}
        hint={t("empty.no_servers_hint")}
        action={
          <div>
            <Button size={32} icon="plus" onClick={onAdd}>
              {t("button.add_server")}
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <Stack gap={24}>
      {Boolean(error) && <McpError error={error} />}
      <Pane flush>
        <TableScroll>
          <Table className="min-w-860">
            <thead>
              <tr>
                <Th>{t("column.server")}</Th>
                <Th>{t("column.transport")}</Th>
                <Th>{t("column.status")}</Th>
                <Th>{t("column.tools")}</Th>
                <Th>{t("column.worst_verdict")}</Th>
                <Th>{t("column.masked")}</Th>
                <Th>{t("column.kg_ingest")}</Th>
                <Th />
              </tr>
            </thead>
            <tbody>
              {!servers.data && <TableSkeletonRows rows={4} columns={8} />}
              {servers.data?.map((server) => (
                <ServerRow
                  key={server.id}
                  server={server}
                  selected={server.id === selectedId}
                  detail={
                    server.id === selectedId ? (
                      <ServerDetail
                        key={server.id}
                        server={server}
                        grants={grants}
                        notice={notice?.serverId === server.id ? notice : null}
                        discovering={busy === `discover:${server.id}`}
                        onDiscover={() => void discover(server)}
                        onChanged={servers.reload}
                        onClearNotice={() => setNotice(null)}
                        onAssign={() => onAssign(server.id)}
                      />
                    ) : undefined
                  }
                  busy={busy}
                  loginNeeded={loginNeeded?.has(server.id) ?? false}
                  onSelect={() =>
                    onSelect(server.id === selectedId ? null : server.id)
                  }
                  onDiscover={() => void discover(server)}
                  onToggleStatus={() =>
                    void act(`status:${server.id}`, () =>
                      setMcpServerStatus(
                        server.id,
                        server.status === "enabled" ? "disabled" : "enabled",
                      ),
                    )
                  }
                  onSetMasked={(masked) =>
                    void act(`privacy:${server.id}`, () =>
                      setMcpServerPrivacyBypass(server.id, !masked),
                    )
                  }
                  onSetKg={(on) =>
                    void act(`kg:${server.id}`, () =>
                      setMcpServerKgIngest(server.id, on),
                    )
                  }
                  onDelete={() =>
                    deleteMcpServer(server.id).then(async () => {
                      if (server.id === selectedId) onSelect(null);
                      await Promise.all([servers.reload(), onGrantsChanged()]);
                      return server;
                    })
                  }
                  onAssign={() => onAssign(server.id)}
                />
              ))}
            </tbody>
          </Table>
        </TableScroll>
      </Pane>
    </Stack>
  );
}
