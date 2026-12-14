"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  EmptyState,
  ErrorBlock,
  Hint,
  IconButton,
  Page,
  PageHeader,
  Pane,
  Pre,
  Row,
  Select,
  Spacer,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import { ApiError, type AuditEntryDto, listAdminAudit } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { dayTimeText } from "../../privacy/date-time";
import { AUDIT_PATH } from "../paths";

const PAGE_SIZE = 50;
const ALL = "all";
const INLINE_JSON_LIMIT = 80;

const FILTERS = [
  { key: "user", action: "user." },
  { key: "auth", action: "auth." },
  { key: "plugin", action: "plugin." },
  { key: "api_key", action: "api_key." },
  { key: "memory", action: "memory." },
  { key: "conductor", action: "conductor." },
  { key: "profile_snapshot", action: "profile_snapshot." },
  { key: "plugin_source", action: "plugin_source." },
  { key: "channel", action: "channel." },
  { key: "mcp_server", action: "mcp_server." },
  { key: "routine", action: "routine." },
  { key: "agent", action: "agent." },
  { key: "credential", action: "credential." },
  { key: "skill", action: "skill." },
  { key: "sandbox", action: "sandbox." },
  { key: "privacy_decision", action: "privacy.field_classification" },
  { key: "privacy_preview", action: "privacy.field_preview" },
  { key: "privacy_auto_approve", action: "privacy.field_auto_approve" },
  { key: "privacy_auto_revoke", action: "privacy.field_auto_revoke" },
] as const;

function inlineJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(inlineJson).join(", ")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).map(
      ([key, item]) => `${JSON.stringify(key)}: ${inlineJson(item)}`,
    );
    return entries.length > 0 ? `{ ${entries.join(", ")} }` : "{}";
  }
  return JSON.stringify(value) ?? "null";
}

/** One line while it fits a column, indented once it would need scrolling. */
function prettyJson(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const inline = inlineJson(value);
  return inline.length <= INLINE_JSON_LIMIT
    ? inline
    : JSON.stringify(value, null, 2);
}

function Payload({ label, value }: { label: string; value: unknown }) {
  const t = useTranslations("audit");
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <span className="text-13 font-medium text-meta">{label}</span>
      <Pre>{prettyJson(value) ?? t("detail.none")}</Pre>
    </div>
  );
}

function ActorCell({ entry }: { entry: AuditEntryDto }) {
  const t = useTranslations("audit");
  if (entry.actor_email !== null) return entry.actor_email;
  if (entry.actor_id !== null)
    return <Code color="text">{entry.actor_id}</Code>;
  return t("actor.system");
}

function AuditDetail({ entry }: { entry: AuditEntryDto }) {
  const t = useTranslations("audit");
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-12">
      <Payload label={t("detail.before")} value={entry.before} />
      <Payload label={t("detail.after")} value={entry.after} />
    </div>
  );
}

function AuditRow({
  entry,
  open,
  onToggle,
}: {
  entry: AuditEntryDto;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("audit");
  const format = useFormatter();
  const now = useNow();
  return (
    <Tr
      selected={open}
      detail={open ? <AuditDetail entry={entry} /> : undefined}
    >
      <Td strong>
        <Code>{dayTimeText(entry.created_at, format, now)}</Code>
      </Td>
      <Td>
        <ActorCell entry={entry} />
      </Td>
      <Td>
        <Code color="text">{entry.action}</Code>
      </Td>
      <Td>
        <Code color="text">{entry.target}</Code>
      </Td>
      <Td>
        <IconButton
          icon={open ? "chevron-down" : "chevron-right"}
          label={t("table.toggle")}
          aria-expanded={open}
          onClick={onToggle}
        />
      </Td>
    </Tr>
  );
}

function ListError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry: () => void;
}) {
  const t = useTranslations("audit");
  const invalid =
    error instanceof ApiError && error.code === "admin_audit.invalid_query";
  return (
    <ErrorBlock
      title={t("error.list")}
      error={error}
      onRetry={onRetry}
      {...(invalid
        ? {
            what: t("error.invalid_query"),
            todo: t("error.invalid_query_todo"),
          }
        : {})}
    />
  );
}

export function AuditScreen() {
  const t = useTranslations("audit");
  const [filter, setFilter] = useState<string>(ALL);
  const [offset, setOffset] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);

  const action = filter === ALL ? "" : filter;
  const requestKey = `${action}:${offset}`;
  const audit = useResource(
    () =>
      listAdminAudit({
        limit: PAGE_SIZE,
        offset,
        ...(action ? { action } : {}),
      }).then((page) => ({ page, key: requestKey })),
    [requestKey],
  );
  const page = audit.data?.key === requestKey ? audit.data.page : undefined;
  const entries = page?.entries;

  const changeFilter = (value: string) => {
    setFilter(value);
    setOffset(0);
    setOpenId(null);
  };

  const goTo = (next: number) => {
    setOffset(Math.max(0, next));
    setOpenId(null);
  };

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        breadcrumbs={[
          { label: t("page.section") },
          { label: t("page.title"), href: AUDIT_PATH },
        ]}
        description={t("page.description")}
        actions={
          <Select
            aria-label={t("filter.label")}
            className="w-240"
            value={filter}
            onChange={changeFilter}
            options={[
              { value: ALL, label: t("filter.all") },
              ...FILTERS.map((option) => ({
                value: option.action,
                label: t(`filter.${option.key}`),
              })),
            ]}
          />
        }
      />
      {audit.error != null && !audit.loading && !entries ? (
        <ListError error={audit.error} onRetry={() => void audit.reload()} />
      ) : entries?.length === 0 ? (
        <EmptyState
          message={action || offset > 0 ? t("empty.filtered") : t("empty.none")}
        />
      ) : (
        <Pane flush>
          <TableScroll>
            <Table rowHeight={52}>
              <thead>
                <tr>
                  <Th>{t("table.time")}</Th>
                  <Th>{t("table.actor")}</Th>
                  <Th>{t("table.action")}</Th>
                  <Th>{t("table.target")}</Th>
                  <Th aria-label={t("table.toggle")} />
                </tr>
              </thead>
              <tbody>
                {!entries && <TableSkeletonRows rows={5} columns={5} />}
                {entries?.map((entry) => (
                  <AuditRow
                    key={entry.id}
                    entry={entry}
                    open={entry.id === openId}
                    onToggle={() =>
                      setOpenId((current) =>
                        current === entry.id ? null : entry.id,
                      )
                    }
                  />
                ))}
              </tbody>
            </Table>
          </TableScroll>
        </Pane>
      )}
      <Row gap={8}>
        {entries && entries.length > 0 && (
          <Hint>
            {t("paging.range", {
              from: offset + 1,
              to: offset + entries.length,
            })}
          </Hint>
        )}
        <Spacer />
        <Button
          size={32}
          variant="ghost"
          icon="chevron-left"
          disabled={offset === 0}
          onClick={() => goTo(offset - PAGE_SIZE)}
        >
          {t("paging.newer")}
        </Button>
        <Button
          size={32}
          variant="ghost"
          iconRight="chevron-right"
          disabled={!page?.has_more}
          onClick={() => goTo(offset + PAGE_SIZE)}
        >
          {t("paging.older")}
        </Button>
      </Row>
    </Page>
  );
}
