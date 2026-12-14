"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useMemo, useState } from "react";

import { ErrorBlock, LoadMore, Skeleton, Stack, Tabs } from "@/components/ui";
import {
  type ConductorRunResult,
  getConductorWorkflowGraph,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { RunChain, RunHeadline } from "./run-chain";
import { buildChain, headlineAlert } from "./run-chain-model";
import { RunMessages } from "./run-messages";
import {
  allMessages,
  type GraphPhase,
  isReportRun,
  mergeItems,
  personalDataRemoved,
  readPhases,
  readStepDisplay,
  type StepDisplay,
  stepResultHeads,
  stepStates,
} from "./run-model";
import { RunPositions } from "./run-positions";
import { useRunItems } from "./use-run-items";

export type RunGraphInfo = {
  phases: GraphPhase[];
  steps: ({ stepId: string } & StepDisplay)[];
};

/** Phases and step labels of a saved graph. */
export function graphInfoOf(graph: unknown, locale: string): RunGraphInfo {
  const steps = (graph as { steps?: unknown } | null)?.steps;
  return {
    phases: readPhases(graph, locale),
    steps: (Array.isArray(steps) ? steps : []).flatMap((step) => {
      if (typeof step !== "object" || step === null) return [];
      const id = (step as { id?: unknown }).id;
      return typeof id === "string"
        ? [
            {
              stepId: id,
              ...readStepDisplay(step as Record<string, unknown>, locale),
            },
          ]
        : [];
    }),
  };
}

const EMPTY_INFO: RunGraphInfo = { phases: [], steps: [] };

type Tab = "positions" | "messages" | "steps";

/**
 * ADR 0417 — what a run did, in the administrator's words: the phase chain, every
 * item with its status, every message. Without typed results it shows the
 * step table alone, as before.
 */
export function RunResults({
  slug,
  result,
  graphInfo,
  steps,
}: {
  slug: string;
  result: ConductorRunResult;
  graphInfo?: RunGraphInfo;
  /** The plain step table with its context toggle. */
  steps: ReactNode;
}) {
  const t = useTranslations("workflows");
  const locale = useLocale();
  const [tab, setTab] = useState<Tab>("positions");
  const graph = useResource(
    () =>
      graphInfo
        ? Promise.resolve(graphInfo)
        : getConductorWorkflowGraph(slug).then((loaded) =>
            graphInfoOf(loaded.graph, locale),
          ),
    [slug, graphInfo, locale],
  );
  const info = graph.data ?? EMPTY_INFO;

  const heads = useMemo(
    () => stepResultHeads(result.steps, locale),
    [result.steps, locale],
  );
  const typed = heads.size > 0;
  const hasItems = [...heads.values()].some(
    (head) => head.itemCount > 0 || head.messageCount > 0,
  );
  const items = useRunItems(slug, result.run.id, hasItems, locale);
  // Totals come from the step heads, never from the loaded page.
  const itemTotal = Math.max(
    0,
    ...[...heads.values()].map((head) => head.itemCount),
  );
  const messageTotal = [...heads.values()].reduce(
    (sum, head) => sum + head.messageCount,
    0,
  );

  const label = useMemo(() => {
    const byId = new Map(info.steps.map((step) => [step.stepId, step.label]));
    return (stepId: string) => byId.get(stepId) ?? stepId;
  }, [info.steps]);

  const chain = useMemo(
    () =>
      buildChain({
        run: result.run,
        steps: result.steps,
        states: stepStates(
          result.run,
          result.steps,
          info.steps.map((step) => step.stepId),
        ),
        heads,
        graphSteps: info.steps,
        phases: info.phases,
        unphasedLabel: t("canvas.band_unphased"),
      }),
    [heads, info.phases, info.steps, result.run, result.steps, t],
  );
  const alert = useMemo(
    () => headlineAlert(chain, result.run),
    [chain, result.run],
  );

  if (!typed) return <>{steps}</>;

  const outcomes = items.outcomes ?? [];
  const merged = mergeItems(outcomes);
  const messages = allMessages(outcomes);
  const report = isReportRun(heads.values());
  const removed = personalDataRemoved(heads.values());

  return (
    <Stack gap={16}>
      <RunHeadline
        report={report}
        messageTotal={messageTotal}
        itemTotal={itemTotal}
        alert={alert}
        status={result.run.status}
      />
      {Boolean(graph.error) && !graph.data && (
        <ErrorBlock
          error={graph.error}
          what={t("results.graph_error")}
          onRetry={() => void graph.reload()}
        />
      )}
      {chain.length > 0 && <RunChain rows={chain} />}
      <Tabs<Tab>
        aria-label={t("results.tabs")}
        value={tab}
        onChange={setTab}
        items={[
          {
            value: "positions",
            label: t("results.tab_positions"),
            count: itemTotal,
          },
          {
            value: "messages",
            label: report
              ? t("results.tab_messages_report")
              : t("results.tab_messages"),
            count: messageTotal,
          },
          { value: "steps", label: t("results.tab_steps") },
        ]}
      />
      {tab === "steps" ? (
        steps
      ) : items.error !== undefined ? (
        <ErrorBlock
          error={items.error}
          what={t("results.items_error")}
          onRetry={items.reload}
        />
      ) : items.outcomes === undefined ? (
        <Skeleton height={160} />
      ) : tab === "positions" ? (
        <RunPositions
          items={merged}
          messages={messages}
          stepLabel={label}
          personalDataRemoved={Boolean(removed)}
          complete={!items.hasMore}
        />
      ) : (
        <RunMessages
          messages={messages}
          stepLabel={label}
          personalDataRemoved={Boolean(removed)}
        />
      )}
      {tab !== "steps" && items.moreError !== undefined && (
        <ErrorBlock
          error={items.moreError}
          what={t("results.more_error")}
          onRetry={items.loadMore}
        />
      )}
      {tab !== "steps" && items.hasMore && items.moreError === undefined && (
        <LoadMore onClick={items.loadMore} loading={items.loadingMore} />
      )}
    </Stack>
  );
}
