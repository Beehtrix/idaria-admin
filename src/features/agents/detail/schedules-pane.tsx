"use client";

import { useFormatter, useTimeZone, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ConfirmAction,
  ErrorBlock,
  Field,
  Hint,
  Modal,
  Mono,
  Pane,
  Row,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  TextArea,
  TextInput,
  Th,
} from "@/components/ui";
import {
  createSchedule,
  deleteSchedule,
  type ScheduleNode,
} from "@/lib/core/agent-builder";
import { callJson } from "@/lib/core/agents";

import { ScheduleBuilder } from "../../flows/schedule-builder";
import { useAgentErrorText } from "./use-agent-error-text";

const DEFAULT_CRON = "0 9 * * *";

/** `until` is on the wire (`scheduleNode`) but not on the core type. */
type ScheduleRow = ScheduleNode & { until?: string | null };

// Not in `lib/core`: #2082 renewal of a schedule whose deadline passed.
function renewSchedule(slug: string, id: string): Promise<unknown> {
  return callJson(
    `/v1/admin/agents/${encodeURIComponent(slug)}/schedules/${encodeURIComponent(id)}/renew`,
    { method: "POST" },
  );
}

function CreateModal({
  slug,
  onClose,
  onCreated,
}: {
  slug: string;
  onClose: () => void;
  onCreated: () => Promise<void>;
}) {
  const t = useTranslations("agent_detail");
  const errorText = useAgentErrorText();
  const zone = useTimeZone();
  const [cron, setCron] = useState(DEFAULT_CRON);
  const [timezone, setTimezone] = useState(zone ?? "UTC");
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    await createSchedule(slug, {
      cron: cron.trim(),
      timezone: timezone.trim() || "UTC",
      // The turn starts from this text; without it the kernel's default
      // „perform your configured routine“ applies (`schedulePrompt`).
      ...(prompt.trim() ? { payload: { prompt: prompt.trim() } } : {}),
    })
      .then(async () => {
        await onCreated();
        onClose();
      })
      .catch((cause: unknown) => setError(errorText(cause)));
    setBusy(false);
  }

  return (
    <Modal
      open
      width={620}
      title={t("schedule.add")}
      description={t("schedule.add_hint")}
      onClose={busy ? undefined : onClose}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={cron.trim() === ""}
            loading={busy}
            onClick={() => void create()}
          >
            {t("schedule.create")}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        <ScheduleBuilder value={cron} onChange={setCron} />
        <Field
          label={t("schedule.timezone")}
          hint={t("schedule.timezone_hint")}
        >
          <TextInput
            mono
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
          />
        </Field>
        <Field
          label={t("schedule.prompt")}
          qualifier={t("label.optional")}
          hint={t("schedule.prompt_hint")}
        >
          <TextArea
            rows={4}
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
        </Field>
        {error && <ErrorBlock what={error} />}
      </Stack>
    </Modal>
  );
}

/**
 * The agent's own schedule triggers (#2082): each runs one bounded turn on
 * its cron until a deadline; an expired one is renewed here.
 */
export function SchedulesPane({
  slug,
  schedules,
  reload,
}: {
  slug: string;
  schedules: readonly ScheduleRow[];
  reload: () => Promise<void>;
}) {
  const t = useTranslations("agent_detail");
  const format = useFormatter();
  const errorText = useAgentErrorText();
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const date = (iso: string | null | undefined) =>
    iso
      ? format.dateTime(new Date(iso), {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : null;

  async function renew(id: string) {
    setBusy(id);
    setError(null);
    await renewSchedule(slug, id)
      .then(() => reload())
      .catch((cause: unknown) => setError(errorText(cause)));
    setBusy(null);
  }

  return (
    <Pane
      flush
      title={t("schedule.title")}
      description={t("schedule.hint")}
      actions={
        <Button size={32} icon="plus" onClick={() => setCreating(true)}>
          {t("schedule.add")}
        </Button>
      }
    >
      {schedules.length === 0 ? (
        <div className="px-18 pb-14">
          <Hint>{t("schedule.empty")}</Hint>
        </div>
      ) : (
        <TableScroll>
          <Table rowHeight={52}>
            <thead>
              <tr>
                <Th>{t("schedule.table_when")}</Th>
                <Th>{t("schedule.table_prompt")}</Th>
                <Th className="w-200">{t("schedule.table_state")}</Th>
                <Th className="w-200" />
              </tr>
            </thead>
            <tbody>
              {schedules.map((row) => {
                const prompt = row.payload["prompt"];
                return (
                  <tr key={row.id}>
                    <Td strong>
                      <div className="flex flex-col gap-2">
                        <Mono size={13}>{row.cron}</Mono>
                        <Mono size={11} color="meta">
                          {row.timezone}
                        </Mono>
                      </div>
                    </Td>
                    <Td>
                      <span className="text-13 text-text">
                        {typeof prompt === "string" && prompt.trim()
                          ? prompt
                          : t("schedule.default_prompt")}
                      </span>
                    </Td>
                    <Td>
                      <div className="flex flex-col gap-2">
                        <Status tone={row.status === "enabled" ? "ok" : "rest"}>
                          {t(`schedule.status.${row.status}`)}
                        </Status>
                        {row.until && (
                          <Hint>
                            {t("schedule.until", {
                              date: date(row.until) ?? "",
                            })}
                          </Hint>
                        )}
                        {row.lastRunAt && (
                          <Hint>
                            {t("schedule.last_run", {
                              date: date(row.lastRunAt) ?? "",
                            })}
                          </Hint>
                        )}
                      </div>
                    </Td>
                    <Td align="right">
                      <Row gap={8} className="justify-end">
                        {row.status === "disabled" && (
                          <Button
                            size={32}
                            loading={busy === row.id}
                            onClick={() => void renew(row.id)}
                          >
                            {t("schedule.renew")}
                          </Button>
                        )}
                        <ConfirmAction
                          level={1}
                          tone="warn"
                          title={t("schedule.delete_title", { cron: row.cron })}
                          confirmLabel={t("schedule.delete")}
                          onConfirm={() =>
                            deleteSchedule(slug, row.id).then(() => reload())
                          }
                          trigger={({ start }) => (
                            <Button size={32} variant="ghost" onClick={start}>
                              {t("schedule.delete")}
                            </Button>
                          )}
                        >
                          {t("schedule.delete_body")}
                        </ConfirmAction>
                      </Row>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </TableScroll>
      )}
      {error && (
        <div className="px-18 pb-14">
          <ErrorBlock what={error} />
        </div>
      )}
      {creating && (
        <CreateModal
          slug={slug}
          onClose={() => setCreating(false)}
          onCreated={reload}
        />
      )}
    </Pane>
  );
}
