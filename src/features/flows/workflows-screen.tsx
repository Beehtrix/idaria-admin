"use client";

import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";

import {
  Button,
  EmptyState,
  ErrorBlock,
  InlineNotice,
  Page,
  PageHeader,
  Skeleton,
  Stack,
  Tabs,
} from "@/components/ui";
import {
  type ConductorRun,
  type ConductorTemplate,
  type ConductorTemplateSlotMapping,
  type ConductorWorkflow,
  fetchConductorTemplates,
  getAuthMe,
  listConductorGroups,
  resolveConductorText,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { takeProposal } from "./graph";
import { GroupsSection } from "./groups-section";
import { listFlowWorkflows } from "./incidents";
import { LiveRun, RunHistory } from "./run-panel";
import { SaveAsTemplate } from "./save-as-template";
import { TemplateGallery } from "./template-gallery";
import { TemplateInstantiate } from "./template-instantiate";
import { Testbank } from "./testbank";
import { useCatalogs } from "./use-catalogs";
import { useClickGuard } from "./use-click-guard";
import { useRunPoll } from "./use-run-poll";
import { useDay } from "./when";
import { WorkflowTable } from "./workflow-table";
import { type WorkflowsTab, workflowsTabOf } from "./workflows-tab";

type Tab = WorkflowsTab;

type Selected = {
  template: ConductorTemplate;
  version?: number;
  mapping?: ConductorTemplateSlotMapping;
};

type LastRuns = ReadonlyMap<string, ConductorRun | null>;

/** The newest last run that failed, among workflows that can still start. */
function latestFailure(list: readonly ConductorWorkflow[], lastRuns: LastRuns) {
  return list
    .flatMap((workflow) => {
      const run = lastRuns.get(workflow.slug);
      return workflow.status === "enabled" && run?.status === "failed"
        ? [{ name: workflow.name, at: run.endedAt ?? run.startedAt }]
        : [];
    })
    .sort((a, b) => b.at.localeCompare(a.at))[0];
}

export function WorkflowsScreen() {
  const t = useTranslations("workflows");
  const day = useDay();
  const params = useSearchParams();
  const locale = useLocale();
  const guard = useClickGuard();

  const workflows = useResource(() => listFlowWorkflows(), []);
  const templates = useResource(() => fetchConductorTemplates(), []);
  const groups = useResource(() => listConductorGroups(), []);
  const viewerMe = useResource(() => getAuthMe(), []);
  const catalogs = useCatalogs();

  const [tab, setTab] = useState<Tab>(workflowsTabOf(params.get("tab")));
  const [selected, setSelected] = useState<Selected | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [history, setHistory] = useState<ConductorWorkflow | null>(null);
  const [saveTemplate, setSaveTemplate] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [activeRuns, setActiveRuns] = useState(false);
  const [statusFailure, setStatusFailure] = useState<unknown>(undefined);
  const [lastRuns, setLastRuns] = useState<LastRuns>(new Map());

  const reportLastRun = useCallback(
    (slug: string, run: ConductorRun | null) => {
      setLastRuns((current) => new Map(current).set(slug, run));
    },
    [],
  );

  const reload = useCallback(() => {
    void workflows.reload();
    void templates.reload();
    void groups.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const live = useRunPoll(reload);

  const list = workflows.data?.workflows ?? [];
  const catalog = useMemo(
    () => templates.data?.templates ?? [],
    [templates.data?.templates],
  );
  const running = live.runningSlug !== null;
  const updates = list.filter((workflow) => workflow.template?.updateAvailable);
  const liveName =
    list.find((workflow) => workflow.slug === live.resultSlug)?.name ?? "";

  const openTemplate = (next: Selected) => {
    catalogs.reload();
    setSelected(next);
    setFormKey((key) => key + 1);
  };

  const templateName = (workflow: ConductorWorkflow) => {
    const template = catalog.find((item) => item.id === workflow.template?.id);
    return template
      ? resolveConductorText(template.name, locale)
      : workflow.name;
  };

  const reinstantiate = (workflow: ConductorWorkflow) => {
    const hint = workflow.template;
    const template = catalog.find((item) => item.id === hint?.id);
    if (hint && template) {
      openTemplate({ template, version: hint.latestVersion });
    }
  };

  // A builder proposal arrives across the navigation, once the catalog is here.
  useEffect(() => {
    if (catalog.length === 0) return;
    const proposal = takeProposal();
    const template = catalog.find((item) => item.id === proposal?.templateId);
    if (!proposal || !template) return;
    const next = {
      template,
      version: proposal.version,
      mapping: proposal.prefill,
    };
    // Runs once per stored proposal: the store is emptied by reading it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelected(next);
    setTab("templates");
  }, [catalog]);

  const tabs = [
    {
      value: "workflows" as const,
      label: t("tab.workflows"),
      count: workflows.data ? list.length : undefined,
    },
    {
      value: "templates" as const,
      label: t("tab.templates"),
      count: templates.data ? catalog.length : undefined,
    },
    { value: "groups" as const, label: t("tab.groups") },
    { value: "testbank" as const, label: t("tab.testbank") },
  ];

  const showLive = live.result !== null || live.error !== undefined || running;
  const liveSlug = live.resultSlug ?? live.runningSlug;
  const liveElsewhere =
    showLive && !list.some((workflow) => workflow.slug === liveSlug);
  const liveRun = (
    <LiveRun
      title={t("run.last_named", { name: liveName })}
      result={live.result}
      slug={live.resultSlug}
      running={running}
      error={live.error}
      onChanged={() => void live.refresh()}
      onClose={live.clear}
    />
  );
  const failure = latestFailure(list, lastRuns);

  return (
    <Page>
      <PageHeader
        title={t("title")}
        breadcrumbs={[
          { label: t("breadcrumb.flows") },
          { label: t("title"), href: "/flows/workflows" },
        ]}
        situation={
          workflows.data && workflows.error === undefined
            ? {
                context: t("situation.count", {
                  total: list.length,
                  active: list.filter(({ status }) => status === "enabled")
                    .length,
                }),
                attention:
                  failure &&
                  t("situation.failed", {
                    name: failure.name,
                    day: day(failure.at),
                  }),
              }
            : undefined
        }
        description={t("description")}
        actions={
          <>
            <Button icon="chat" href="/flows/workflows/new?view=chat">
              {t("action.design_in_chat")}
            </Button>
            <Button variant="primary" icon="plus" href="/flows/workflows/new">
              {t("action.new")}
            </Button>
          </>
        }
      />
      <Tabs
        items={tabs}
        value={tab}
        onChange={setTab}
        aria-label={t("tab.label")}
      />
      {tab === "workflows" && (
        <>
          {updates.map((workflow) => (
            <InlineNotice
              key={workflow.id}
              tone="info"
              icon="download-alt"
              title={t("template.update_title", {
                name: templateName(workflow),
                from: workflow.template?.version ?? 1,
                to: workflow.template?.latestVersion ?? 1,
              })}
              actions={
                <Button size={32} onClick={() => reinstantiate(workflow)}>
                  {t("template.reinstantiate", {
                    version: workflow.template?.latestVersion ?? 1,
                  })}
                </Button>
              }
            >
              {t("template.update_body", {
                version: workflow.template?.latestVersion ?? 1,
              })}
            </InlineNotice>
          ))}
          {notice && (
            <InlineNotice
              tone="info"
              title={notice}
              onDismiss={() => setNotice(null)}
              dismissLabel={t("button.close")}
            />
          )}
          {activeRuns && (
            <InlineNotice
              tone="warn"
              title={t("workflow.delete_active_runs")}
              onDismiss={() => setActiveRuns(false)}
              dismissLabel={t("button.close")}
            />
          )}
          {statusFailure !== undefined && <ErrorBlock error={statusFailure} />}
          {workflows.error !== undefined && workflows.data === undefined ? (
            <ErrorBlock
              title={t("workflow.load_error")}
              error={workflows.error}
              onRetry={() => void workflows.reload()}
            />
          ) : workflows.data === undefined ? (
            <Skeleton height={200} />
          ) : list.length === 0 ? (
            <EmptyState
              title={t("workflow.empty_title")}
              message={t("workflow.empty")}
              action={
                <Button
                  variant="primary"
                  icon="plus"
                  href="/flows/workflows/new"
                >
                  {t("action.new")}
                </Button>
              }
            />
          ) : (
            <WorkflowTable
              workflows={list}
              runningSlug={live.runningSlug}
              selectedSlug={history?.slug ?? live.resultSlug}
              detailFor={(workflow) => {
                const liveHere = showLive && liveSlug === workflow.slug;
                const historyHere = history?.slug === workflow.slug;
                if (!liveHere && !historyHere) return null;
                return (
                  <Stack gap={20}>
                    {liveHere && liveRun}
                    {historyHere && (
                      <RunHistory
                        key={workflow.slug}
                        slug={workflow.slug}
                        name={workflow.name}
                      />
                    )}
                  </Stack>
                );
              }}
              locked={running}
              onRun={(workflow) => {
                if (guard()) void live.run(workflow.slug);
              }}
              onHistory={(workflow) =>
                setHistory((current) =>
                  current?.slug === workflow.slug ? null : workflow,
                )
              }
              onSaveAsTemplate={(workflow) => {
                setNotice(null);
                setSaveTemplate(workflow.slug);
              }}
              onChanged={reload}
              onActiveRuns={(workflow) => {
                setActiveRuns(true);
                setHistory(workflow);
              }}
              onStatusFailed={setStatusFailure}
              onLastRun={reportLastRun}
            />
          )}
          {saveTemplate && (
            <SaveAsTemplate
              key={saveTemplate}
              workflowSlug={saveTemplate}
              templates={catalog}
              viewer={viewerMe.data?.user.id ?? null}
              viewerPending={viewerMe.loading}
              onPublished={({ id, version }) => {
                setSaveTemplate(null);
                setNotice(t("workflow.template_published", { id, version }));
                void templates.reload();
              }}
              onCancel={() => setSaveTemplate(null)}
            />
          )}
          {liveElsewhere && liveRun}
        </>
      )}
      {tab === "templates" && (
        <TemplateGallery
          templates={templates}
          viewer={viewerMe.data?.user.id ?? null}
          onUse={(template) => openTemplate({ template })}
        />
      )}
      {tab === "groups" && <GroupsSection groups={groups} />}
      {tab === "testbank" && <Testbank onEmitted={reload} />}
      {selected && (
        <TemplateInstantiate
          key={`${selected.template.id}-${formKey}`}
          template={selected.template}
          version={selected.version}
          initialMapping={selected.mapping}
          catalogs={catalogs}
          onCreated={() => {
            setSelected(null);
            reload();
            setTab("workflows");
          }}
          onCancel={() => setSelected(null)}
          onOpenGroups={() => {
            setSelected(null);
            setTab("groups");
          }}
        />
      )}
    </Page>
  );
}
