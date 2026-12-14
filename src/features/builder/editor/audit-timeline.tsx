"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import {
  Code,
  Hint,
  ListRow,
  LoadMore,
  Pane,
  Skeleton,
  Stack,
} from "@/components/ui";
import { type BuilderAuditEvent, listBuilderAudit } from "@/lib/core/api";

import { errorText } from "./shared";

const PAGE_SIZE = 30;
const KNOWN_ACTIONS = [
  "personality_updated",
  "quality_updated",
  "spec_patched",
  "slot_filled",
];

function useAuditDetail() {
  const t = useTranslations("builder.editor");
  return (event: BuilderAuditEvent): string => {
    const details = event.details ?? {};
    const list = (key: string) =>
      Array.isArray(details[key]) ? (details[key] as unknown[]) : [];
    const parts: string[] = [];
    if (event.action === "personality_updated") {
      if (typeof details["template"] === "string" && details["template"]) {
        parts.push(t("audit.template", { template: details["template"] }));
      }
      if (list("axes").length > 0) {
        parts.push(t("audit.axes", { count: list("axes").length }));
      }
      if (details["hasCustomNotes"]) parts.push(t("audit.notes"));
    }
    if (event.action === "quality_updated") {
      if (details["sycophancy"]) {
        parts.push(
          t("audit.sycophancy", { value: String(details["sycophancy"]) }),
        );
      }
      if (list("presets").length > 0) {
        parts.push(t("audit.presets", { count: list("presets").length }));
      }
      const custom = details["customCount"];
      if (typeof custom === "number" && custom > 0) {
        parts.push(t("audit.custom", { count: custom }));
      }
    }
    if (event.action === "spec_patched") {
      parts.push(t("audit.operations", { count: list("ops").length }));
    }
    if (event.action === "slot_filled") {
      parts.push(
        t("audit.slot", {
          slot: String(details["slotKey"] ?? "?"),
          bytes: typeof details["bytes"] === "number" ? details["bytes"] : 0,
        }),
      );
    }
    return parts.join(" · ");
  };
}

export function AuditTimeline({ draftId }: { draftId: string }) {
  const t = useTranslations("builder.editor");
  const format = useFormatter();
  const detail = useAuditDetail();
  const [events, setEvents] = useState<BuilderAuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      await listBuilderAudit(draftId, { limit: PAGE_SIZE, offset })
        .then((page) => {
          setTotal(page.total);
          setEvents((current) =>
            offset === 0 ? page.events : [...current, ...page.events],
          );
          setError(null);
          return page;
        })
        .catch((err: unknown) => setError(errorText(err)));
      setLoading(false);
    },
    [draftId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first page
    void load(0);
  }, [load]);

  return (
    <Pane
      pad={16}
      gap={8}
      title={t("audit.title")}
      description={t("audit.count", { count: events.length, total })}
    >
      {error && (
        <span role="alert" className="text-13 text-status-danger">
          {error}
        </span>
      )}
      {events.length === 0 && loading && <Skeleton height={44} />}
      {events.length === 0 && !loading && !error && (
        <Hint>{t("audit.empty")}</Hint>
      )}
      <Stack gap={0}>
        {events.map((event) => (
          <ListRow
            key={event.id}
            title={
              KNOWN_ACTIONS.includes(event.action) ? (
                t(`audit.action_${event.action}`)
              ) : (
                <Code>{event.action}</Code>
              )
            }
            subtitle={detail(event) || undefined}
            trailing={
              <Hint>{format.relativeTime(new Date(event.createdAt), now)}</Hint>
            }
          />
        ))}
      </Stack>
      {events.length < total && (
        <LoadMore loading={loading} onClick={() => void load(events.length)} />
      )}
    </Pane>
  );
}
