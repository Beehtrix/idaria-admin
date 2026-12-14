"use client";

import { useTranslations } from "next-intl";

import { ErrorBlock, InlineNotice, Skeleton, Stack } from "@/components/ui";
import { getAgentGraph } from "@/lib/core/agent-builder";
import { listBuilderModels } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { HelpersPane } from "./helpers-pane";
import { SchedulesPane } from "./schedules-pane";
import { useAgentErrorText } from "./use-agent-error-text";
import { WorkingModesPane } from "./working-modes-pane";

/** How the agent works: working modes, helpers and its own schedules. */
export function WorkTab({ slug }: { slug: string }) {
  const t = useTranslations("agent_detail");
  const errorText = useAgentErrorText();
  const graph = useResource(() => getAgentGraph(slug), [slug]);
  const models = useResource(() => listBuilderModels(), []);

  let helpers;
  if (graph.error !== undefined && !graph.data) {
    helpers = (
      <ErrorBlock
        title={t("helper.title")}
        what={errorText(graph.error)}
        error={graph.error}
        onRetry={() => void graph.reload()}
      />
    );
  } else if (!graph.data) {
    helpers = <Skeleton height={260} />;
  } else {
    helpers = (
      <>
        {models.error !== undefined && (
          <InlineNotice tone="warn" title={t("routing.catalog_unavailable")} />
        )}
        <HelpersPane
          slug={slug}
          helpers={graph.data.helpers}
          models={models.data?.models ?? []}
          reload={graph.reload}
        />
        <SchedulesPane
          slug={slug}
          schedules={graph.data.schedules}
          reload={graph.reload}
        />
      </>
    );
  }

  return (
    <Stack gap={16}>
      <WorkingModesPane slug={slug} />
      {helpers}
    </Stack>
  );
}
