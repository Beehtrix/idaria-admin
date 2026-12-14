"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  DegradedSection,
  ErrorBlock,
  Hint,
  Pane,
  Row,
  Skeleton,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
} from "@/components/ui";
import {
  clearKillSwitch,
  type ExecutionScopeDto,
  type KillSwitchDto,
  releaseReservation,
  setKillSwitch,
  stopDiscussion,
} from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import { isInstanceStopped, loadExecutionOverview } from "./execution";
import { HeldReservations, RunningDiscussions } from "./execution-held";

function ScopesTable({
  scopes,
  locked,
  act,
}: {
  scopes: readonly ExecutionScopeDto[];
  locked: boolean;
  act: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const t = useTranslations("agents_index");
  const format = useFormatter();
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });

  return (
    <TableScroll>
      <Table rowHeight={52}>
        <thead>
          <tr>
            <Th>{t("execution.col_agent")}</Th>
            <Th className="w-200">{t("execution.col_process")}</Th>
            <Th>{t("execution.col_limits")}</Th>
            <Th className="w-260" />
          </tr>
        </thead>
        <tbody>
          {scopes.map((scope) => (
            <tr key={scope.id}>
              <Td strong>
                <Stack gap={2}>
                  <span className="text-14 text-ink">{scope.agent_slug}</span>
                  {scope.stopped ? (
                    <Status tone="down">{t("execution.stopped")}</Status>
                  ) : (
                    <Status tone="ok">
                      {t(`execution.kind.${scope.kind}`)}
                    </Status>
                  )}
                </Stack>
              </Td>
              <Td>
                <Code size={12} color="meta">
                  {scope.process_id}
                </Code>
              </Td>
              <Td>
                <Stack gap={2}>
                  <span className="text-13">
                    {t(
                      scope.deadline_wait
                        ? "execution.until_waiting"
                        : "execution.until",
                      { when: when(scope.deadline) },
                    )}
                  </span>
                  <Hint>
                    {t("execution.used", {
                      actions: scope.used.actions,
                      actionBudget: scope.budget.actions,
                      calls: scope.used.model_calls,
                      callBudget: scope.budget.model_calls,
                    })}
                  </Hint>
                </Stack>
              </Td>
              <Td>
                {!scope.stopped && (
                  <Row gap={16}>
                    <TextLink
                      disabled={locked}
                      onClick={() =>
                        void act(() =>
                          setKillSwitch({
                            level: "process",
                            agent_slug: scope.agent_slug,
                            process_id: scope.process_id,
                          }),
                        )
                      }
                    >
                      {t("execution.stop_process")}
                    </TextLink>
                    <TextLink
                      disabled={locked}
                      onClick={() =>
                        void act(() =>
                          setKillSwitch({
                            level: "agent",
                            agent_slug: scope.agent_slug,
                          }),
                        )
                      }
                    >
                      {t("execution.stop_agent")}
                    </TextLink>
                  </Row>
                )}
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

function KillSwitches({
  switches,
  locked,
  act,
}: {
  switches: readonly KillSwitchDto[];
  locked: boolean;
  act: (work: () => Promise<unknown>) => Promise<void>;
}) {
  const t = useTranslations("agents_index");
  const format = useFormatter();
  if (switches.length === 0) return null;

  return (
    <Stack gap={8}>
      {switches.map((entry) => {
        const values = {
          by: entry.set_by,
          when: format.dateTime(new Date(entry.set_at), {
            dateStyle: "medium",
            timeStyle: "short",
          }),
          agent: entry.agent_slug ?? "",
          process: entry.process_id ?? "",
        };
        return (
          <div
            key={entry.id}
            className="flex min-w-0 flex-wrap items-center justify-between gap-12 rounded-control bg-surface px-14 py-10"
          >
            <Stack gap={2}>
              <Status tone="down">
                {t(`execution.switch_${entry.level}`, values)}
              </Status>
              {entry.reason && <Hint>{entry.reason}</Hint>}
            </Stack>
            <Button
              size={32}
              disabled={locked}
              onClick={() => void act(() => clearKillSwitch(entry.id))}
            >
              {t("execution.resume")}
            </Button>
          </div>
        );
      })}
    </Stack>
  );
}

/**
 * #2090: what blueprint plugins may do right now, and the administrator's stop.
 * A kill switch refuses every further action in its reach until it is
 * cleared; it ends and deletes nothing. Agent discussions and held
 * chats follow with their own controls.
 */
export function ExecutionPane({ refreshKey }: { refreshKey: number }) {
  const t = useTranslations("agents_index");
  const overview = useResource(() => loadExecutionOverview(), [refreshKey]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    setError(undefined);
    await work().catch((cause: unknown) => setError(cause));
    await overview.reload();
    setBusy(false);
  }

  if (overview.error !== undefined && !overview.data) {
    return (
      <DegradedSection
        title={t("execution.title")}
        reason={t("execution.load_error")}
        onRetry={() => void overview.reload()}
      />
    );
  }
  if (!overview.data) return <Skeleton height={120} />;

  const data = overview.data;
  const stoppedAll = isInstanceStopped(data);

  return (
    <Pane
      title={t("execution.title")}
      description={t("execution.intro")}
      actions={
        !stoppedAll && (
          <ConfirmAction
            level={1}
            tone="warn"
            title={t("execution.stop_all_title")}
            confirmLabel={t("execution.stop_all")}
            onConfirm={() =>
              setKillSwitch({ level: "instance" }).then(() => overview.reload())
            }
            trigger={({ start, busy: confirming }) => (
              <Button
                size={32}
                variant="danger"
                disabled={busy}
                loading={confirming}
                onClick={start}
              >
                {t("execution.stop_all")}
              </Button>
            )}
          >
            {t("execution.stop_all_body")}
          </ConfirmAction>
        )
      }
      pad={20}
      gap={16}
    >
      <Stack gap={20}>
        {error !== undefined && <ErrorBlock error={error} />}
        <KillSwitches switches={data.kill_switches} locked={busy} act={act} />
        {data.scopes.length > 0 ? (
          <ScopesTable scopes={data.scopes} locked={busy} act={act} />
        ) : (
          <Hint>{t("execution.nothing_running")}</Hint>
        )}
        <RunningDiscussions
          discussions={data.discussions}
          loadFailed={data.discussions_failed}
          locked={busy}
          onStop={(workflowId) =>
            stopDiscussion(workflowId).then(() => overview.reload())
          }
        />
        <HeldReservations
          reservations={data.reservations ?? []}
          locked={busy}
          onRelease={(id) =>
            releaseReservation(id).then(() => overview.reload())
          }
        />
      </Stack>
    </Pane>
  );
}
