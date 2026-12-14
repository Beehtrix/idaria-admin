"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Button, EmptyState, InlineNotice, Tabs } from "@/components/ui";
import { listInconsistencies, listMergeCandidates } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { listExcerptDuplicates } from "../knowledge-api";
import { KnowledgePage, useKnowledgeCrumbs } from "../shared/page-shell";
import { SourceFailure } from "../shared/source-failure";
import { useQueryParams } from "../shared/use-query-param";
import { BulkDetectBar } from "./bulk-detect-bar";
import { DuplicateDetail } from "./duplicate-detail";
import { ExcerptDuplicateDetail } from "./excerpt-duplicate-detail";
import { InconsistencyDetail } from "./inconsistency-detail";
import {
  DuplicateRow,
  ExcerptRow,
  InconsistencyRow,
  IssueListPane,
} from "./issue-list";
import {
  byRank,
  type IssueFilter,
  LIST_LIMIT,
  type Mode,
  MODES,
} from "./maintenance-types";

const SEVERITY_RANK = { high: 3, medium: 2, low: 1 };

type Notice = { tone: "info" | "warn"; title: string; body?: string };

function cappedCount(count: number | null | undefined) {
  if (count === null || count === undefined) return undefined;
  return count >= LIST_LIMIT ? `${LIST_LIMIT}+` : count;
}

function apiStatus(filter: IssueFilter) {
  return filter === "all" ? undefined : filter;
}

function useIssueLists(mode: Mode, filter: IssueFilter) {
  const status = apiStatus(filter);
  const inconsistencies = useResource(
    () => listInconsistencies({ status, limit: LIST_LIMIT }),
    [filter],
  );
  const memories = useResource(
    () => listMergeCandidates({ status, limit: LIST_LIMIT }),
    [filter],
  );
  // Only on its tab: the list route is broken in the middleware, see the API
  // file. Every other tab stays free of that failing request.
  const excerpts = useResource(
    () =>
      mode === "excerpts"
        ? listExcerptDuplicates(status, LIST_LIMIT)
        : Promise.resolve([]),
    [mode, filter],
  );
  const sorted = useMemo(
    () => ({
      inconsistencies: [...(inconsistencies.data?.items ?? [])].sort(
        byRank((item) => SEVERITY_RANK[item.props.severity]),
      ),
      memories: [...(memories.data?.items ?? [])].sort(
        byRank((item) => item.props.cosine_sim),
      ),
      excerpts: [...(excerpts.data ?? [])].sort(
        byRank((item) => item.props.cosine_sim),
      ),
    }),
    [inconsistencies.data, memories.data, excerpts.data],
  );
  return { inconsistencies, memories, excerpts, sorted };
}

/** Open counts for the tabs. Each one may fail alone. */
function useOpenCounts() {
  return useResource(async () => {
    const [inconsistencies, memories] = await Promise.allSettled([
      listInconsistencies({ status: "open", limit: LIST_LIMIT }),
      listMergeCandidates({ status: "open", limit: LIST_LIMIT }),
    ]);
    return {
      inconsistencies:
        inconsistencies.status === "fulfilled"
          ? inconsistencies.value.items.length
          : null,
      highInconsistencies:
        inconsistencies.status === "fulfilled"
          ? inconsistencies.value.items.filter(
              (item) => item.props.severity === "high",
            ).length
          : 0,
      memories:
        memories.status === "fulfilled" ? memories.value.items.length : null,
    };
  }, []);
}

export function MaintenanceScreen() {
  const t = useTranslations("maintenance");
  const crumbs = useKnowledgeCrumbs();
  const query = useQueryParams();
  const rawTab = query.get("tab");
  const mode: Mode = MODES.includes(rawTab as Mode)
    ? (rawTab as Mode)
    : "inconsistencies";
  const [filter, setFilter] = useState<IssueFilter>("open");
  const [notice, setNotice] = useState<Notice | null>(null);

  const lists = useIssueLists(mode, filter);
  const counts = useOpenCounts();

  const active = lists[mode];
  const rows = lists.sorted[mode];
  const selectedId = query.get("id");
  const firstId = rows[0]?.id ?? null;
  const showStatus = filter !== "open";

  // The first entry stays in the light until the administrator picks another.
  const shownId =
    selectedId && rows.some((row) => row.id === selectedId)
      ? selectedId
      : selectedId && active.loading
        ? selectedId
        : firstId;

  const reloadAll = () => {
    void lists.inconsistencies.reload();
    void lists.memories.reload();
    void lists.excerpts.reload();
    void counts.reload();
  };

  const select = (id: string) => query.set({ id });

  const settle = (next: Notice) => {
    setNotice(next);
    query.set({ id: null });
    reloadAll();
  };

  const resolved = () => settle({ tone: "info", title: t("notice.resolved") });

  const stale = () =>
    settle({
      tone: "warn",
      title: t("resolve.stale_title"),
      body: t("resolve.stale_body"),
    });

  const tabs = [
    {
      value: "inconsistencies" as const,
      label: t("tab.inconsistencies"),
      count: cappedCount(counts.data?.inconsistencies),
    },
    {
      value: "memories" as const,
      label: t("tab.memories"),
      count: cappedCount(counts.data?.memories),
    },
    {
      value: "excerpts" as const,
      label: t("tab.excerpts"),
      count:
        mode === "excerpts" && filter === "open"
          ? cappedCount(rows.length)
          : undefined,
    },
  ];

  const open = counts.data?.inconsistencies ?? null;
  const high = counts.data?.highInconsistencies ?? 0;
  const capped = open !== null && open >= LIST_LIMIT;

  return (
    <KnowledgePage
      breadcrumbs={[crumbs.root, { label: t("title.page") }]}
      title={t("title.page")}
      situation={
        open === null
          ? undefined
          : {
              context: capped
                ? t("situation.count_capped", { count: LIST_LIMIT })
                : t("situation.count", { count: open }),
              attention:
                high > 0
                  ? t(capped ? "situation.high_capped" : "situation.high", {
                      count: high,
                    })
                  : undefined,
            }
      }
      description={t("description.page")}
      actions={
        mode !== "inconsistencies" && (
          <Button
            size={32}
            icon="refresh"
            loading={active.loading}
            onClick={reloadAll}
          >
            {t("button.reload")}
          </Button>
        )
      }
    >
      <Tabs
        aria-label={t("title.page")}
        items={tabs}
        value={mode}
        onChange={(tab) => {
          setNotice(null);
          query.set({ tab, id: null });
        }}
      />
      <BulkDetectBar key={mode} mode={mode} onFinished={reloadAll} />
      {notice && (
        <InlineNotice
          tone={notice.tone}
          title={notice.title}
          onDismiss={() => setNotice(null)}
          dismissLabel={t("button.dismiss")}
        >
          {notice.body}
        </InlineNotice>
      )}
      {active.error !== undefined ? (
        <SourceFailure
          error={active.error}
          title={t(`tab.${mode}`)}
          unavailable={t(`unavailable.${mode}`)}
          onRetry={() => void active.reload()}
        />
      ) : (
        <div className="grid grid-cols-[340px_minmax(0,1fr)] items-start gap-20">
          <IssueListPane
            filter={filter}
            onFilter={(next) => {
              setFilter(next);
              query.set({ id: null });
            }}
            loading={active.loading}
            empty={rows.length === 0}
            emptyLabel={t("empty.filtered")}
          >
            {mode === "inconsistencies" &&
              lists.sorted.inconsistencies.map((item) => (
                <InconsistencyRow
                  key={item.id}
                  item={item}
                  active={item.id === shownId}
                  onSelect={() => select(item.id)}
                  showStatus={showStatus}
                />
              ))}
            {mode === "memories" &&
              lists.sorted.memories.map((item) => (
                <DuplicateRow
                  key={item.id}
                  item={item}
                  active={item.id === shownId}
                  onSelect={() => select(item.id)}
                  showStatus={showStatus}
                />
              ))}
            {mode === "excerpts" &&
              lists.sorted.excerpts.map((item) => (
                <ExcerptRow
                  key={item.id}
                  item={item}
                  active={item.id === shownId}
                  onSelect={() => select(item.id)}
                  showStatus={showStatus}
                />
              ))}
          </IssueListPane>
          {!shownId && !active.loading && (
            <EmptyState
              title={t(`tab.${mode}`)}
              message={
                filter === "open"
                  ? t(`empty.open_${mode}`)
                  : t("empty.filtered")
              }
              hint={
                filter === "open" ? t(`empty.open_hint_${mode}`) : undefined
              }
            />
          )}
          {shownId && mode === "inconsistencies" && (
            <InconsistencyDetail
              key={shownId}
              id={shownId}
              onResolved={resolved}
              onStale={stale}
            />
          )}
          {shownId && mode === "memories" && (
            <DuplicateDetail
              key={shownId}
              id={shownId}
              onResolved={resolved}
              onStale={stale}
            />
          )}
          {shownId && mode === "excerpts" && (
            <ExcerptDuplicateDetail
              key={shownId}
              id={shownId}
              onResolved={resolved}
              onStale={stale}
            />
          )}
        </div>
      )}
    </KnowledgePage>
  );
}
