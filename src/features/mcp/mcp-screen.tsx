"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Hint,
  InlineNotice,
  Page,
  PageHeader,
  Pane,
  ResultReceipt,
  Stack,
  Tabs,
} from "@/components/ui";
import {
  listMcpGrants,
  listMcpServers,
  rescanAllMcpServers,
} from "@/lib/core/agent-builder";
import { supportDetail } from "@/lib/core/scan-failure";
import { useResource } from "@/lib/use-resource";

import { AddServerModal } from "./add-server-modal";
import { AuditPane } from "./audit-pane";
import { BindingsPane } from "./bindings-pane";
import type { CatalogServer } from "./catalog/catalog-api";
import { CatalogWizard } from "./catalog/catalog-wizard";
import { resolveMcpDeepLink } from "./catalog/deep-link";
import { GrantsPane } from "./grants-pane";
import { MarketplacePane } from "./marketplace-pane";
import { McpError } from "./mcp-error";
import { toolState } from "./mcp-lib";
import { PluginAccessPane } from "./plugin-access-pane";
import { ServersPane, useLoginNeeded } from "./servers-pane";

type McpTab =
  "servers" | "marketplace" | "grants" | "plugins" | "bindings" | "audit";

type RescanResult = Awaited<ReturnType<typeof rescanAllMcpServers>>;

export function McpScreen() {
  const t = useTranslations("mcp");
  const servers = useResource(
    () => listMcpServers().then((r) => r.servers),
    [],
  );
  const grants = useResource(() => listMcpGrants().then((r) => r.grants), []);
  const loginNeeded = useLoginNeeded(servers.data);
  const [tab, setTab] = useState<McpTab>("servers");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [assignServer, setAssignServer] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [rescan, setRescan] = useState<RescanResult>();
  const [rescanError, setRescanError] = useState<unknown>();
  // ADR 0418 — `?connect=<catalogId>[&step=auth]` opens the catalog wizard
  // (from an incident, a plugin setting or a link).
  const params = useSearchParams();
  const router = useRouter();
  const link = resolveMcpDeepLink(
    {
      connect: params.get("connect"),
      server: params.get("server"),
      step: params.get("step"),
    },
    servers.data as CatalogServer[] | undefined,
  );
  const connect = link.catalogId;
  const closeWizard = () => {
    router.replace("/capabilities/mcp");
    void servers.reload();
  };

  const openServer = (id: string) => {
    setSelectedId(id);
    setTab("servers");
  };

  const runRescan = async () => {
    setRescanning(true);
    setRescan(undefined);
    setRescanError(undefined);
    await rescanAllMcpServers()
      .then(async (result) => {
        setRescan(result);
        await servers.reload();
        return result;
      })
      .catch((cause: unknown) => setRescanError(cause));
    setRescanning(false);
  };

  const needsLogin = (servers.data ?? []).filter((server) =>
    loginNeeded?.has(server.id),
  );
  const needsAcknowledgement = (servers.data ?? [])
    .filter((server) => server.status === "enabled")
    .flatMap((server) => server.discoveredTools)
    .filter((tool) => toolState(tool).needsAcknowledgement);
  const situation =
    servers.data && !servers.error && loginNeeded
      ? {
          context: t("situation.count", {
            servers: servers.data.length,
            tools: servers.data.flatMap((s) => s.discoveredTools).length,
          }),
          attention: needsLogin[0]
            ? t("situation.needs_auth", {
                count: needsLogin.length,
                name: needsLogin[0].name,
              })
            : needsAcknowledgement.length > 0
              ? t("situation.needs_acknowledgement", {
                  count: needsAcknowledgement.length,
                })
              : undefined,
        }
      : undefined;

  return (
    <Page>
      <PageHeader
        title={t("title.page")}
        breadcrumbs={[
          { label: t("breadcrumb.capabilities") },
          { label: t("title.page"), href: "/capabilities/mcp" },
        ]}
        situation={situation}
        actions={
          <>
            <Button
              variant="ghost"
              icon="refresh"
              loading={rescanning}
              onClick={() => void runRescan()}
            >
              {t("button.rescan_all")}
            </Button>
            <Button
              variant="primary"
              icon="plus"
              onClick={() => setAdding(true)}
            >
              {t("button.add_server")}
            </Button>
          </>
        }
      />

      {Boolean(rescanError) && (
        <McpError
          error={rescanError}
          what={t("error.rescan_failed")}
          onRetry={() => void runRescan()}
        />
      )}
      {rescan && (
        <Pane
          pad={16}
          title={t("rescan.title")}
          tone={rescan.failures.length > 0 ? "warn" : "ok"}
          actions={
            <Button
              variant="ghost"
              size={32}
              onClick={() => setRescan(undefined)}
            >
              {t("button.dismiss")}
            </Button>
          }
        >
          <Stack>
            <ResultReceipt
              applied={t("rescan.applied", {
                servers: rescan.scannedServers,
                tools: rescan.scannedTools,
              })}
              failed={
                rescan.failures.length > 0
                  ? t("rescan.failed", { count: rescan.failures.length })
                  : undefined
              }
            />
            {rescan.failures.map((failure) => (
              <Hint key={failure.serverId}>
                {failure.serverName}: {supportDetail(failure.error)}
              </Hint>
            ))}
          </Stack>
        </Pane>
      )}

      {link.missingServer && (
        <InlineNotice
          tone="warn"
          title={t("catalog.link_server_missing")}
          onDismiss={() => router.replace("/capabilities/mcp")}
        >
          {t("catalog.link_server_missing_next", { id: link.missingServer })}
        </InlineNotice>
      )}

      <Tabs<McpTab>
        aria-label={t("title.page")}
        value={tab}
        onChange={setTab}
        items={[
          { value: "servers", label: t("tab.servers") },
          { value: "marketplace", label: t("tab.marketplace") },
          { value: "grants", label: t("tab.grants") },
          { value: "plugins", label: t("tab.plugins") },
          { value: "bindings", label: t("tab.bindings") },
          { value: "audit", label: t("tab.audit") },
        ]}
      />

      {tab === "servers" && (
        <ServersPane
          servers={servers}
          loginNeeded={loginNeeded}
          selectedId={selectedId ?? (connect ? null : link.serverId)}
          onSelect={setSelectedId}
          onAssign={(id) => {
            setAssignServer(id);
            setTab("grants");
          }}
          onAdd={() => setAdding(true)}
          grants={grants.data}
          onGrantsChanged={grants.reload}
        />
      )}
      {tab === "marketplace" && (
        <MarketplacePane
          onImported={servers.reload}
          onOpenServer={openServer}
        />
      )}
      {tab === "grants" && (
        <GrantsPane
          key={assignServer}
          initialServer={assignServer}
          servers={servers}
          grants={grants}
        />
      )}
      {tab === "plugins" && <PluginAccessPane />}
      {tab === "bindings" && <BindingsPane />}
      {tab === "audit" && <AuditPane servers={servers.data} />}

      {connect && (
        <CatalogWizard
          key={connect}
          catalogId={connect}
          serverId={link.serverId ?? undefined}
          startAt={link.atAuth ? "auth" : "service"}
          onClose={closeWizard}
          continueHref="/flows/workflows"
          onDone={(server) => openServer(server.id)}
        />
      )}
      {adding && (
        <AddServerModal
          onClose={() => setAdding(false)}
          onCreated={async (server) => {
            await servers.reload();
            setAdding(false);
            openServer(server.id);
          }}
        />
      )}
    </Page>
  );
}
