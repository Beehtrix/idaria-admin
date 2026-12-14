"use client";

import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Modal,
  Page,
  PageHeader,
  Skeleton,
  Stack,
  Status,
  Tabs,
  TextLink,
} from "@/components/ui";
import { reachesAnybody } from "@/lib/core/agent-availability";
import {
  type AdminAgentDto,
  getAgentGrants,
  isModeratorAgent,
  listAdminAgents,
} from "@/lib/core/agents";
import { runtimeUnavailableCause } from "@/lib/core/runtime-readiness";
import { useResource } from "@/lib/use-resource";

import { AgentRuntimeSetupState } from "../shared/agent-runtime-setup-state";
import { AutoMemoryPane } from "./auto-memory-pane";
import { AvailabilityTab } from "./availability-tab";
import { ChannelsTab } from "./channels-tab";
import { CredentialGrantsPane } from "./credential-grants-pane";
import { HeaderActions, RenameModal } from "./detail-header-actions";
import { type DetailTab, resolveTab, tabsFor } from "./detail-tabs";
import { IdentityTab } from "./identity-tab";
import { MemoryTab } from "./memory-tab";
import { ModelTab } from "./model-tab";
import { ModeratorBody } from "./moderator-body";
import { PeersTab } from "./peers-tab";
import { PluginsTab } from "./plugins-tab";
import { TemplateExportModal } from "./template-export-modal";
import { ToolsTab } from "./tools-tab";
import { UnsavedChangesContext, useUnsavedTracker } from "./unsaved-guard";
import { WorkTab } from "./work-tab";

/** Tabs whose label lives in the `agent_detail` catalogue. */
const DETAIL_LABELS: ReadonlySet<DetailTab> = new Set([
  "availability",
  "teams",
  "work",
  "engine",
  "moderation",
]);

function StandardPanel({
  agent,
  tab,
  reloadAgent,
}: {
  agent: AdminAgentDto;
  tab: DetailTab;
  reloadAgent: () => Promise<void>;
}) {
  const slug = agent.slug;
  if (tab === "identity") return <IdentityTab slug={slug} />;
  if (tab === "availability") {
    return (
      <AvailabilityTab
        slug={slug}
        name={agent.name}
        availability={agent.availability}
        reloadAgent={reloadAgent}
      />
    );
  }
  if (tab === "model") return <ModelTab slug={slug} />;
  if (tab === "peers") return <PeersTab slug={slug} />;
  if (tab === "teams") return <ChannelsTab slug={slug} />;
  if (tab === "plugins") return <PluginsTab slug={slug} />;
  if (tab === "tools") {
    return (
      <Stack gap={24}>
        <ToolsTab slug={slug} />
        <CredentialGrantsPane
          slug={slug}
          onChanged={() => void reloadAgent()}
        />
      </Stack>
    );
  }
  if (tab === "work") return <WorkTab slug={slug} />;
  if (tab === "memory") {
    return (
      <Stack gap={24}>
        <MemoryTab slug={slug} />
        <AutoMemoryPane slug={slug} />
      </Stack>
    );
  }
  return null;
}

export function AgentDetail({
  slug,
  initialTab,
}: {
  slug: string;
  initialTab: DetailTab;
}) {
  const t = useTranslations("agents");
  const tDetail = useTranslations("agent_detail");
  const agents = useResource(() => listAdminAgents(), []);
  const grants = useResource(() => getAgentGrants(slug), [slug]);
  const [tab, setTab] = useState(initialTab);
  const [renaming, setRenaming] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [actionError, setActionError] = useState<unknown>(undefined);
  const unsaved = useUnsavedTracker();
  const [pendingTab, setPendingTab] = useState<DetailTab | null>(null);

  const crumbs = [
    { label: t("page.agents") },
    { label: t("page.title"), href: "/agents/all" },
    { label: slug },
  ];

  const setupCause = agents.error
    ? runtimeUnavailableCause(agents.error)
    : null;
  if (setupCause !== null) {
    return (
      <Page>
        <PageHeader title={slug} breadcrumbs={crumbs} />
        <AgentRuntimeSetupState cause={setupCause} />
      </Page>
    );
  }
  if (agents.error !== undefined && !agents.data) {
    return (
      <Page>
        <PageHeader title={slug} breadcrumbs={crumbs} />
        <ErrorBlock
          title={t("page.load_error")}
          error={agents.error}
          onRetry={() => void agents.reload()}
        />
      </Page>
    );
  }
  if (!agents.data) {
    return (
      <Page>
        <PageHeader title={slug} breadcrumbs={crumbs} />
        <Skeleton height={420} />
      </Page>
    );
  }

  const agent = agents.data.agents.find((item) => item.slug === slug);
  if (!agent) notFound();

  const enabled = agent.status === "enabled";
  const moderator = isModeratorAgent(agent);
  const tabs = tabsFor(moderator);
  const current = resolveTab(tab, tabs);
  const reachesNobody =
    !moderator &&
    agent.availability !== undefined &&
    !reachesAnybody(agent.availability);

  function changeTab(next: DetailTab) {
    unsaved.clear();
    setTab(next);
    // A tab is no navigation: only the URL follows, the page is not re-fetched.
    const url = new URL(window.location.href);
    if (next === "identity") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }

  /** Leaving a tab with unsaved input asks first: its edits go with it. */
  function requestTab(next: DetailTab) {
    if (next === current) return;
    if (unsaved.hasUnsaved()) {
      setPendingTab(next);
      return;
    }
    changeTab(next);
  }

  const tabBar = (
    <Tabs
      aria-label={t("detail_tab.aria")}
      value={current}
      onChange={requestTab}
      items={tabs.map((value) => ({
        value,
        label: DETAIL_LABELS.has(value)
          ? tDetail(`tab.${value}`)
          : t(`detail_tab.${value}`),
        count: value === "tools" ? grants.data?.tool_grants.length : undefined,
      }))}
    />
  );

  return (
    <Page>
      <div className="flex flex-col gap-10">
        <PageHeader
          title={agent.name}
          breadcrumbs={crumbs}
          actions={
            <HeaderActions
              agent={agent}
              reload={agents.reload}
              onError={setActionError}
              onRename={() => setRenaming(true)}
              onExport={() => setExporting(true)}
            />
          }
        />
        <div className="flex flex-wrap items-center gap-18">
          <Code size={13}>{agent.slug}</Code>
          <Status tone={enabled ? "ok" : "rest"}>
            {t(enabled ? "status.enabled" : "status.disabled")}
          </Status>
          <Status tone={agent.active ? "ok" : "rest"}>
            {t(
              agent.active
                ? "status.runtime_active"
                : "status.runtime_inactive",
            )}
          </Status>
          {moderator && (
            <span className="text-13 text-meta">
              {tDetail("moderator.kind")}
            </span>
          )}
          {reachesNobody && (
            <span className="flex items-center gap-8">
              <Status tone="warn">
                {tDetail("availability.header_nobody")}
              </Status>
              <TextLink onClick={() => requestTab("availability")}>
                {tDetail("availability.header_fix")}
              </TextLink>
            </span>
          )}
          <span className="text-13 text-meta">
            {t("header.privacy_full", { profile: agent.privacy_profile })}
          </span>
          <span className="text-13 text-meta">
            {t("header.id")}{" "}
            <Code size={12} color="text">
              {agent.id}
            </Code>
          </span>
        </div>
      </div>
      {actionError !== undefined && <ErrorBlock error={actionError} />}
      <UnsavedChangesContext.Provider value={unsaved.report}>
        {moderator ? (
          <ModeratorBody
            agent={agent}
            tab={current}
            tabBar={tabBar}
            onOpenTab={requestTab}
            reloadAgent={agents.reload}
          />
        ) : (
          <>
            {tabBar}
            <StandardPanel
              agent={agent}
              tab={current}
              reloadAgent={agents.reload}
            />
          </>
        )}
      </UnsavedChangesContext.Provider>
      {renaming && (
        <RenameModal
          agent={agent}
          onClose={() => setRenaming(false)}
          onSaved={agents.reload}
        />
      )}
      {(pendingTab !== null || unsaved.pendingHref !== null) && (
        <Modal
          open
          tone="warn"
          title={tDetail("unsaved.title")}
          onClose={() => {
            setPendingTab(null);
            unsaved.stay();
          }}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setPendingTab(null);
                  unsaved.stay();
                }}
              >
                {tDetail("unsaved.stay")}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (pendingTab !== null) changeTab(pendingTab);
                  setPendingTab(null);
                  unsaved.leave();
                }}
              >
                {tDetail(
                  pendingTab !== null ? "unsaved.leave" : "unsaved.leave_page",
                )}
              </Button>
            </>
          }
        >
          <span className="text-14 leading-[1.5] text-text">
            {tDetail(
              pendingTab !== null ? "unsaved.body" : "unsaved.body_page",
            )}
          </span>
        </Modal>
      )}
      {exporting && (
        <TemplateExportModal slug={slug} onClose={() => setExporting(false)} />
      )}
    </Page>
  );
}
