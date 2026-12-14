"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import {
  ConfirmAction,
  DegradedSection,
  ErrorBlock,
  Hint,
  InlineNotice,
  Pane,
  Stack,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
} from "@/components/ui";
import {
  type DeletedAgentDto,
  type EndOfServiceDto,
  listDeletedAgents,
  purgeDeletedAgent,
} from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

/** What ended with an agent that was just disabled or deleted (#2088). */
export type EndOfServiceResult = {
  agentName: string;
  change: "disabled" | "deleted";
  report: EndOfServiceDto;
};

export function EndOfServiceNotice({
  result,
  onDismiss,
}: {
  result: EndOfServiceResult;
  onDismiss: () => void;
}) {
  const t = useTranslations("agents_index");
  const { report } = result;
  const owed = t("end_of_service.notices_owed", {
    count: report.system_notices_owed,
  });
  return (
    <InlineNotice
      tone={report.process_outcome === "failed" ? "warn" : "info"}
      title={t(`end_of_service.${result.change}`, { name: result.agentName })}
      onDismiss={onDismiss}
      dismissLabel={t("end_of_service.dismiss")}
    >
      <Stack gap={6}>
        <span>
          {report.process_outcome === "failed"
            ? t("end_of_service.plugin_failed", {
                detail: report.process_detail ?? "",
              })
            : t("end_of_service.processes", {
                count: report.processes.length,
              })}
        </span>
        {report.processes.map((process) => (
          <Hint key={process.process_id}>
            {t(
              process.outcome === "failed"
                ? "end_of_service.outcome_failed"
                : process.report_posted === true
                  ? "end_of_service.outcome_reported"
                  : "end_of_service.outcome_aborted",
              {
                channel: process.channel_type,
                chat: process.chat_id,
              },
            )}
            {process.detail ? ` · ${process.detail}` : ""}
          </Hint>
        ))}
        <span>
          {t("end_of_service.subscriptions", {
            count: report.subscriptions_ended.length,
          })}
        </span>
        {owed.length > 0 && <Hint>{owed}</Hint>}
      </Stack>
    </InlineNotice>
  );
}

/** A middleware that predates tombstones has no deleted agents (404). */
async function loadDeleted() {
  return listDeletedAgents().catch((cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 404) {
      return { retention_days: 0, agents: [] as DeletedAgentDto[] };
    }
    throw cause;
  });
}

function PurgeAction({
  agent,
  retentionDays,
  locked,
  onDone,
  onError,
}: {
  agent: DeletedAgentDto;
  retentionDays: number;
  locked: boolean;
  onDone: (botsNotReleased: readonly string[]) => Promise<void>;
  /** The dialog closes; the page says what went wrong. */
  onError: (cause: unknown) => void;
}) {
  const t = useTranslations("agents_index");
  const typed = !agent.purgeable_without_confirmation;
  return (
    <ConfirmAction
      level={typed ? 3 : 2}
      tone="down"
      title={t("deleted.purge_title", { slug: agent.slug })}
      confirmLabel={t("deleted.purge")}
      acknowledgeLabel={t("deleted.acknowledge")}
      typeValue={typed ? agent.slug : undefined}
      typeLabel={
        typed
          ? t("deleted.type_slug", { days: retentionDays, slug: agent.slug })
          : undefined
      }
      onConfirm={() =>
        purgeDeletedAgent(agent.id, typed ? agent.slug : undefined)
          .then((result) => onDone(result.bots_not_released ?? []))
          .catch(onError)
      }
      trigger={({ start }) => (
        <TextLink disabled={locked} onClick={start}>
          {t("deleted.purge")}
        </TextLink>
      )}
    >
      {t("deleted.purge_body")}
    </ConfirmAction>
  );
}

/**
 * #2088: a delete keeps the agent's record, so a chat bound to it is
 * not taken over by another agent. Removing it for good is this separate
 * step; inside the retention period the administrator types the slug.
 */
export function DeletedAgentsPane({ refreshKey }: { refreshKey: number }) {
  const t = useTranslations("agents_index");
  const format = useFormatter();
  const deleted = useResource(() => loadDeleted(), [refreshKey]);
  const [bots, setBots] = useState<readonly string[]>([]);
  const [error, setError] = useState<unknown>(undefined);

  if (deleted.error !== undefined && !deleted.data) {
    return (
      <DegradedSection
        title={t("deleted.title")}
        reason={t("deleted.load_error")}
        onRetry={() => void deleted.reload()}
      />
    );
  }
  if (!deleted.data || deleted.data.agents.length === 0) {
    return bots.length > 0 ? (
      <InlineNotice
        tone="warn"
        title={t("deleted.bots_not_released", { bots: bots.join(", ") })}
        onDismiss={() => setBots([])}
      />
    ) : null;
  }

  const when = (iso: string, withTime = true) =>
    format.dateTime(
      new Date(iso),
      withTime
        ? { dateStyle: "medium", timeStyle: "short" }
        : { dateStyle: "medium" },
    );
  const { retention_days: retentionDays, agents } = deleted.data;

  return (
    <Pane flush title={t("deleted.title")} description={t("deleted.intro")}>
      {error !== undefined && (
        <div className="px-18 pt-14">
          <ErrorBlock
            error={error}
            what={
              error instanceof ApiError && error.code === "bot_release_failed"
                ? t("deleted.bot_release_failed")
                : t("deleted.purge_failed")
            }
          />
        </div>
      )}
      {bots.length > 0 && (
        <div className="px-18 pt-14">
          <InlineNotice
            tone="warn"
            title={t("deleted.bots_not_released", { bots: bots.join(", ") })}
            onDismiss={() => setBots([])}
          />
        </div>
      )}
      <TableScroll>
        <Table rowHeight={52}>
          <thead>
            <tr>
              <Th>{t("deleted.col_agent")}</Th>
              <Th className="w-260">{t("deleted.col_deleted")}</Th>
              <Th className="w-180" />
            </tr>
          </thead>
          <tbody>
            {agents.map((agent) => (
              <tr key={agent.id}>
                <Td strong>
                  <Stack gap={2}>
                    <span className="text-14 text-ink">{agent.name}</span>
                    <span className="font-mono text-12 text-meta">
                      {agent.slug}
                    </span>
                  </Stack>
                </Td>
                <Td>
                  <Stack gap={2}>
                    <span className="text-13">
                      {agent.deleted_by
                        ? t("deleted.when_by", {
                            when: when(agent.deleted_at),
                            by: agent.deleted_by,
                          })
                        : when(agent.deleted_at)}
                    </span>
                    {!agent.purgeable_without_confirmation && (
                      <Hint>
                        {t("deleted.purgeable_from", {
                          when: when(agent.purgeable_from, false),
                        })}
                      </Hint>
                    )}
                  </Stack>
                </Td>
                <Td>
                  <PurgeAction
                    agent={agent}
                    retentionDays={retentionDays}
                    locked={deleted.loading}
                    onDone={async (notReleased) => {
                      setError(undefined);
                      setBots(notReleased);
                      await deleted.reload();
                    }}
                    onError={(cause) => {
                      setError(cause);
                      void deleted.reload();
                    }}
                  />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Pane>
  );
}
