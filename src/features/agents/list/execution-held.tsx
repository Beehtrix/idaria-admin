"use client";

import { useFormatter, useTranslations } from "next-intl";

import {
  Code,
  ConfirmAction,
  Hint,
  InlineNotice,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
} from "@/components/ui";
import type {
  HeldReservationDto,
  RunningDiscussionDto,
} from "@/lib/core/agents";

function useWhen() {
  const format = useFormatter();
  return (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });
}

function SubHeading({ title, intro }: { title: string; intro: string }) {
  return (
    <Stack gap={4}>
      <span className="text-14 font-medium text-ink">{title}</span>
      <Hint>{intro}</Hint>
    </Stack>
  );
}

/**
 * #2067: agents discussing a topic with each other. They hold no execution
 * scope, so the kill switches do not reach them; their own stop is final.
 */
export function RunningDiscussions({
  discussions,
  loadFailed,
  locked,
  onStop,
}: {
  discussions: readonly RunningDiscussionDto[];
  loadFailed: boolean;
  locked: boolean;
  onStop: (workflowId: string) => Promise<unknown>;
}) {
  const t = useTranslations("agents_index");
  const when = useWhen();
  if (discussions.length === 0 && !loadFailed) return null;

  return (
    <Stack>
      <SubHeading
        title={t("execution.discussions_title")}
        intro={t("execution.discussions_intro")}
      />
      {loadFailed && (
        <InlineNotice tone="warn" title={t("execution.discussions_failed")} />
      )}
      {discussions.length > 0 && (
        <TableScroll>
          <Table rowHeight={52}>
            <thead>
              <tr>
                <Th>{t("execution.col_discussion")}</Th>
                <Th className="w-260">{t("execution.col_chat")}</Th>
                <Th className="w-150" />
              </tr>
            </thead>
            <tbody>
              {discussions.map((entry) => {
                const details = [
                  entry.opened_by
                    ? t("execution.discussion_opened_by", {
                        agent: entry.opened_by,
                      })
                    : null,
                  entry.participants.length > 0
                    ? t("execution.discussion_participants", {
                        agents: entry.participants.join(", "),
                      })
                    : null,
                  entry.started_at
                    ? t("execution.discussion_started", {
                        when: when(entry.started_at),
                      })
                    : null,
                  entry.expires_at
                    ? t("execution.discussion_expires", {
                        when: when(entry.expires_at),
                      })
                    : null,
                ].filter((part): part is string => part !== null);
                return (
                  <tr key={entry.workflow_id}>
                    <Td strong>
                      <Stack gap={2}>
                        <span className="text-14 text-ink">
                          {entry.topic ??
                            t("execution.discussion_no_topic", {
                              slug: entry.slug,
                            })}
                        </span>
                        <Hint>{details.join(" · ")}</Hint>
                        {entry.incomplete && (
                          <Status tone="warn">
                            {t("execution.discussion_incomplete")}
                          </Status>
                        )}
                      </Stack>
                    </Td>
                    <Td>
                      {entry.chat ? (
                        <Stack gap={2}>
                          <span className="text-13">
                            {entry.chat.channel_type}
                          </span>
                          <Code size={12} color="meta">
                            {entry.chat.chat_id}
                          </Code>
                        </Stack>
                      ) : (
                        <Hint>–</Hint>
                      )}
                    </Td>
                    <Td>
                      {entry.stop_requested_at ? (
                        <Status tone="down">
                          {t("execution.discussion_stop_requested")}
                        </Status>
                      ) : (
                        <ConfirmAction
                          level={1}
                          tone="down"
                          title={t("execution.discussion_stop_title")}
                          confirmLabel={t("execution.discussion_stop")}
                          cancelLabel={t("execution.discussion_keep")}
                          onConfirm={() => onStop(entry.workflow_id)}
                          trigger={({ start }) => (
                            <TextLink disabled={locked} onClick={start}>
                              {t("execution.discussion_stop")}
                            </TextLink>
                          )}
                        >
                          {t("execution.discussion_stop_body")}
                        </ConfirmAction>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </TableScroll>
      )}
    </Stack>
  );
}

/**
 * Rollout defect D34: every chat that is held right now, whoever
 * holds it. Releasing frees it for the next process and ends nothing.
 */
export function HeldReservations({
  reservations,
  locked,
  onRelease,
}: {
  reservations: readonly HeldReservationDto[];
  locked: boolean;
  onRelease: (id: string) => Promise<unknown>;
}) {
  const t = useTranslations("agents_index");
  const when = useWhen();
  if (reservations.length === 0) return null;

  return (
    <Stack>
      <SubHeading
        title={t("execution.reservations_title")}
        intro={t("execution.reservations_intro")}
      />
      <TableScroll>
        <Table rowHeight={52}>
          <thead>
            <tr>
              <Th>{t("execution.col_chat")}</Th>
              <Th>{t("execution.col_holder")}</Th>
              <Th className="w-150" />
            </tr>
          </thead>
          <tbody>
            {reservations.map((entry) => (
              <tr key={entry.id}>
                <Td strong>
                  <Stack gap={2}>
                    <span className="text-13">{entry.channel_type}</span>
                    <Code size={12} color="meta">
                      {entry.chat_id}
                    </Code>
                  </Stack>
                </Td>
                <Td>
                  <span className="text-13">
                    {entry.holder_kind === "agent_discussion"
                      ? t("execution.held_by_discussion", {
                          when: when(entry.reserved_at),
                        })
                      : t("execution.held_by_process", {
                          agent: entry.agent_slug ?? entry.plugin_id ?? "",
                          process: entry.process_id,
                          when: when(entry.reserved_at),
                        })}
                  </span>
                </Td>
                <Td>
                  <ConfirmAction
                    level={1}
                    title={t("execution.release_title")}
                    confirmLabel={t("execution.release")}
                    cancelLabel={t("execution.release_keep")}
                    confirmVariant="primary"
                    onConfirm={() => onRelease(entry.id)}
                    trigger={({ start }) => (
                      <TextLink disabled={locked} onClick={start}>
                        {t("execution.release")}
                      </TextLink>
                    )}
                  >
                    {t("execution.release_body")}
                  </ConfirmAction>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Stack>
  );
}
