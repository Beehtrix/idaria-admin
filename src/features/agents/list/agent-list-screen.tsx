"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Hint,
  InlineNotice,
  Page,
  PageHeader,
  Pane,
  Skeleton,
  Stack,
  Status,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import {
  type AdminAgentDto,
  type AgentChangeResult,
  deleteAdminAgent,
  listAdminAgents,
  listAdminBlueprints,
  listAgentPluginCatalog,
  patchAdminAgent,
  triggerAgentReload,
} from "@/lib/core/agents";
import { getLastTurn } from "@/lib/core/api";
import { runtimeUnavailableCause } from "@/lib/core/runtime-readiness";
import { useResource } from "@/lib/use-resource";

import { PluginAssignment } from "../detail/plugin-assignment";
import { deriveChannelType, isDefaultAgent } from "../shared/agent-format";
import { AgentReachSummary } from "../shared/agent-reach";
import { holdsBaseModulesOnly } from "../shared/agent-reach-lines";
import { AgentRuntimeSetupState } from "../shared/agent-runtime-setup-state";
import { useBroadReachConfirm } from "../shared/broad-reach";
import { AgentAdvanced } from "./agent-advanced";
import { ModelCell, RowActions } from "./agent-row";
import { BlueprintPane, type PluginNavLink } from "./blueprint-pane";
import { blueprintSections, standardAgents } from "./blueprint-sections";
import { CreateAgentModal } from "./create-agent-modal";
import { DefaultAgentsPane } from "./default-agents-pane";
import {
  DeletedAgentsPane,
  EndOfServiceNotice,
  type EndOfServiceResult,
} from "./end-of-service";
import { ExecutionPane } from "./execution-pane";
import { FirstAgentPane } from "./first-agent-pane";
import { RoutingTestPane, StandardPane } from "./platform-panes";

type Creating = { id: string; name: string } | "standard" | null;

export function AgentListScreen({
  pluginNav = [],
}: {
  /** Plugin nav entries: the engine's moderations view links from here. */
  pluginNav?: readonly PluginNavLink[];
}) {
  const t = useTranslations("agents");
  const agents = useResource(() => listAdminAgents());
  const catalog = useResource(() => listAgentPluginCatalog());
  // Never rejects: `null` = a middleware without the endpoint.
  const blueprints = useResource(() => listAdminBlueprints());
  // Only colours the situation line, so its failure is not an error here.
  const lastTurn = useResource(() =>
    getLastTurn()
      .then((response) => response.lastTurn)
      .catch(() => null),
  );
  const broadReach = useBroadReachConfirm();
  const [creating, setCreating] = useState<Creating>(null);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [writeError, setWriteError] = useState<unknown>(undefined);
  const [writeWhat, setWriteWhat] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [endOfService, setEndOfService] = useState<EndOfServiceResult | null>(
    null,
  );
  // Bumped after a delete or a create: deleted agents and running processes re-read.
  const [revision, setRevision] = useState(0);

  const all = useMemo(() => agents.data?.agents ?? [], [agents.data]);
  const list = useMemo(() => standardAgents(all), [all]);
  const sections = useMemo(
    () =>
      blueprints.data === undefined
        ? []
        : blueprintSections(all, blueprints.data),
    [all, blueprints.data],
  );
  const defaultId = agents.data?.default_agent_id ?? null;
  const defaultSlug =
    list.find((agent) => agent.id === defaultId)?.slug ?? null;

  const channelTypes = useMemo(
    () =>
      [
        ...new Set(
          (catalog.data?.items ?? [])
            .filter((entry) => entry.kind === "channel")
            .map((entry) => deriveChannelType(entry.id)),
        ),
      ].sort(),
    [catalog.data],
  );

  /** One write at a time; the list is re-read after each. */
  async function run(
    op: () => Promise<unknown>,
    whatOf?: (cause: unknown) => string | undefined,
  ): Promise<boolean> {
    setBusy(true);
    setWriteError(undefined);
    setWriteWhat(undefined);
    setNotice(null);
    const ok = await op()
      .then(() => true)
      .catch((cause: unknown) => {
        setWriteError(cause);
        setWriteWhat(whatOf?.(cause));
        return false;
      });
    await agents.reload();
    setBusy(false);
    return ok;
  }

  /** #2088: a disable or a delete answers with what ended with the agent. */
  function recordChange(
    agent: AdminAgentDto,
    change: "disabled" | "deleted",
    result: AgentChangeResult | undefined,
  ) {
    if (result?.end_of_service) {
      setEndOfService({
        agentName: agent.name,
        change,
        report: result.end_of_service,
      });
    }
    if (change === "deleted") setRevision((value) => value + 1);
  }

  async function toggleAgent(agent: AdminAgentDto) {
    const disabling = agent.status === "enabled";
    const result = await patchAdminAgent(agent.slug, {
      status: disabling ? "disabled" : "enabled",
    });
    if (disabling) recordChange(agent, "disabled", result);
    return result;
  }

  async function deleteAgent(agent: AdminAgentDto) {
    const result = await deleteAdminAgent(agent.slug);
    recordChange(agent, "deleted", result);
    await agents.reload();
    return result;
  }

  const setupCause = agents.error
    ? runtimeUnavailableCause(agents.error)
    : null;
  const notRunning = list.filter(
    (agent) => agent.status === "enabled" && !agent.active,
  );
  const situation =
    agents.data && agents.error === undefined && lastTurn.data !== undefined
      ? {
          context: t("situation.count", {
            count: list.length,
            active: list.filter((agent) => agent.active).length,
          }),
          attention:
            lastTurn.data?.status === "failed"
              ? t("situation.failed_turn")
              : notRunning[0] &&
                t("situation.inactive", {
                  count: notRunning.length,
                  name: notRunning[0].name,
                }),
        }
      : undefined;
  const header = (
    <PageHeader
      title={t("page.title")}
      breadcrumbs={[
        { label: t("page.agents") },
        { label: t("page.title"), href: "/agents/all" },
      ]}
      situation={situation}
      description={t("page.description")}
      actions={
        setupCause === null && (
          <>
            <Button
              variant="ghost"
              icon="refresh"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await triggerAgentReload();
                  setNotice(t("page.reload_done", { actions: result.actions }));
                })
              }
            >
              {t("button.reload_registry")}
            </Button>
            <Button
              variant="primary"
              icon="plus"
              disabled={busy}
              onClick={() => setCreating("standard")}
            >
              {t("button.create")}
            </Button>
          </>
        )
      }
    />
  );

  if (setupCause !== null) {
    return (
      <Page>
        {header}
        <AgentRuntimeSetupState cause={setupCause} />
      </Page>
    );
  }

  const rowCallbacks = {
    locked: busy,
    onToggle: (agent: AdminAgentDto) => run(() => toggleAgent(agent)),
    onDelete: (agent: AdminAgentDto) => deleteAgent(agent),
  };

  return (
    <Page>
      {header}
      {broadReach.dialog}
      <FirstAgentPane
        guard={broadReach.guard}
        onCreated={async () => {
          await agents.reload();
          setRevision((value) => value + 1);
        }}
      />
      {agents.error !== undefined && agents.data === undefined ? (
        <ErrorBlock
          title={t("page.load_error")}
          error={agents.error}
          onRetry={() => void agents.reload()}
        />
      ) : (
        <>
          {writeError !== undefined && (
            <ErrorBlock error={writeError} what={writeWhat} />
          )}
          {notice && <InlineNotice tone="info" title={notice} />}
          {endOfService && (
            <EndOfServiceNotice
              result={endOfService}
              onDismiss={() => setEndOfService(null)}
            />
          )}
          {catalog.error !== undefined && (
            <InlineNotice
              tone="warn"
              title={t("page.catalog_error")}
              actions={
                <Button
                  size={32}
                  icon="refresh"
                  onClick={() => void catalog.reload()}
                >
                  {t("button.reload")}
                </Button>
              }
            />
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-20">
            {agents.data ? (
              <StandardPane
                agents={list}
                defaultSlug={defaultSlug}
                locked={busy}
                run={run}
                guard={broadReach.guard}
              />
            ) : (
              <Skeleton height={190} />
            )}
            <RoutingTestPane channelTypes={channelTypes} locked={busy} />
          </div>
          <Pane
            flush
            title={
              agents.data
                ? t("table.count", { count: list.length })
                : t("page.title")
            }
          >
            {agents.data && list.length === 0 ? (
              <div className="p-18">
                <Hint>{t("table.empty")}</Hint>
              </div>
            ) : (
              <TableScroll>
                <Table rowHeight={52}>
                  <thead>
                    <tr>
                      <Th>{t("table.agent")}</Th>
                      <Th className="w-170">{t("table.status")}</Th>
                      <Th className="w-110">{t("table.runtime")}</Th>
                      <Th className="w-230">{t("table.model")}</Th>
                      <Th className="w-70">{t("table.plugins")}</Th>
                      <Th className="w-90">{t("table.bindings")}</Th>
                      <Th className="w-96" />
                    </tr>
                  </thead>
                  <tbody>
                    {!agents.data && <TableSkeletonRows rows={4} columns={7} />}
                    {list.map((agent) => {
                      const isDefault = isDefaultAgent(agent, defaultId);
                      const enabled = agent.status === "enabled";
                      return (
                        <Tr
                          key={agent.id}
                          selected={agent.slug === selectedSlug}
                          detail={
                            agent.slug === selectedSlug ? (
                              <Stack gap={20}>
                                <AgentAdvanced
                                  key={agent.slug}
                                  agent={agent}
                                  channelTypes={channelTypes}
                                  locked={busy}
                                  run={run}
                                  reload={agents.reload}
                                />
                                {catalog.data && (
                                  <PluginAssignment
                                    key={`${agent.slug}:${JSON.stringify(agent.plugins)}`}
                                    slug={agent.slug}
                                    agentName={agent.name}
                                    plugins={agent.plugins}
                                    catalog={catalog.data.items}
                                    locked={busy}
                                    onSaved={agents.reload}
                                  />
                                )}
                              </Stack>
                            ) : undefined
                          }
                          muted={!enabled}
                          onClick={() =>
                            setSelectedSlug((current) =>
                              current === agent.slug ? null : agent.slug,
                            )
                          }
                        >
                          <Td strong>
                            <div className="flex flex-col gap-2">
                              <span className="inline-flex items-baseline gap-8">
                                <span className="text-14 font-medium text-ink">
                                  {agent.name}
                                </span>
                                {isDefault && (
                                  <span className="rounded-keycap border border-line-strong px-6 py-0 text-12 leading-18 text-meta">
                                    {t("table.standard")}
                                  </span>
                                )}
                              </span>
                              <Code size={12} color="meta">
                                {agent.slug}
                              </Code>
                              <AgentReachSummary reach={agent.reach} />
                            </div>
                          </Td>
                          <Td>
                            {enabled ? (
                              <Status tone="ok">{t("status.enabled")}</Status>
                            ) : (
                              <Status tone="rest">
                                {t("status.disabled")}
                              </Status>
                            )}
                          </Td>
                          <Td>
                            <Status tone={agent.active ? "neutral" : "rest"}>
                              {t(
                                agent.active
                                  ? "status.active"
                                  : "status.inactive",
                              )}
                            </Status>
                          </Td>
                          <Td>
                            <ModelCell agent={agent} />
                          </Td>
                          <Td>
                            {/* ADR-0366 — the instance default's rows are not in effect. */}
                            {holdsBaseModulesOnly(agent)
                              ? 0
                              : agent.plugins.filter((p) => p.enabled).length}
                          </Td>
                          <Td>{agent.bindings.length}</Td>
                          <Td>
                            {/* The row selects; its controls must not. */}
                            <div onClick={(event) => event.stopPropagation()}>
                              <RowActions
                                agent={agent}
                                locked={busy}
                                run={run}
                                reload={agents.reload}
                                onToggle={toggleAgent}
                                onDelete={deleteAgent}
                              />
                            </div>
                          </Td>
                        </Tr>
                      );
                    })}
                  </tbody>
                </Table>
              </TableScroll>
            )}
          </Pane>
          {agents.data && (
            <DefaultAgentsPane
              agents={list}
              channelTypes={channelTypes}
              locked={busy}
              guard={broadReach.guard}
            />
          )}
          {sections.map((section) => (
            <BlueprintPane
              key={section.id}
              section={section}
              pluginNav={pluginNav}
              onCreate={(id, name) => setCreating({ id, name })}
              {...rowCallbacks}
            />
          ))}
        </>
      )}
      <ExecutionPane refreshKey={revision} />
      <DeletedAgentsPane refreshKey={revision} />
      {creating !== null && (
        <CreateAgentModal
          blueprint={creating === "standard" ? undefined : creating}
          onClose={() => {
            setCreating(null);
            setRevision((value) => value + 1);
            void agents.reload();
          }}
        />
      )}
    </Page>
  );
}
