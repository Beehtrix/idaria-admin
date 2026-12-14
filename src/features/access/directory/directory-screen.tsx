"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import {
  Button,
  Code,
  EmptyState,
  ErrorBlock,
  Hint,
  IconButton,
  LoadMore,
  Page,
  PageHeader,
  Pane,
  Row,
  SearchInput,
  Segmented,
  Spacer,
  Stack,
  Status,
  type StatusTone,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import { useHasCapability } from "@/lib/admin-capabilities-context";
import {
  type DirectoryPerson,
  type DirectorySourceState,
  listDirectory,
  syncDirectory,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { rowProps } from "../../privacy/row-props";
import { shortDateTime } from "../../shared/date-text";
import { NotSetUp } from "../../shared/not-set-up";
import { useDebounced } from "../../shared/use-debounced";
import { DIRECTORY_PATH } from "../paths";
import { PersonDetail } from "./person-detail";

type StatusFilter = "all" | "active" | "deprovisioned";

const SEARCH_DELAY_MS = 300;
/** While a sync runs, the sources are re-read at this interval. */
const SYNC_POLL_MS = 5_000;

function sourceTone(source: DirectorySourceState): StatusTone {
  if (source.running) return "neutral";
  if (source.lastError || !source.registered) return "warn";
  return source.lastCompletedAt ? "ok" : "rest";
}

function SourceRow({
  source,
  onSync,
  syncing,
}: {
  source: DirectorySourceState;
  onSync: () => void;
  syncing: boolean;
}) {
  const t = useTranslations("directory");
  const format = useFormatter();
  const state = source.running
    ? t("sources.running")
    : source.lastCompletedAt
      ? t("sources.last_sync", {
          at: shortDateTime(source.lastCompletedAt, format),
        })
      : t("sources.never_synced");
  return (
    <Row gap={12} justify="between">
      <div className="flex min-w-0 flex-col gap-3">
        <span className="text-14 font-medium text-ink">
          {t("sources.tenant")} <Code color="text">{source.tenantId}</Code>
        </span>
        <Status tone={sourceTone(source)}>{state}</Status>
        {source.lastError && (
          <Status tone="down">
            {t("sources.last_error", { error: source.lastError })}
          </Status>
        )}
        {!source.registered && <Hint>{t("sources.not_registered")}</Hint>}
      </div>
      <Button
        size={32}
        loading={syncing}
        disabled={!source.registered || source.running}
        onClick={onSync}
      >
        {t("sources.sync_now")}
      </Button>
    </Row>
  );
}

function PersonRow({
  person,
  open,
  onToggle,
}: {
  person: DirectoryPerson;
  open: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations("directory");
  return (
    <Tr
      selected={open}
      detail={open ? <PersonDetail id={person.id} /> : undefined}
      {...rowProps(onToggle)}
    >
      <Td strong>
        {person.displayName || person.upn || person.objectId}
        <br />
        <span className="text-13 leading-[1.45] text-meta">
          {person.mail ?? person.upn ?? person.objectId}
        </span>
      </Td>
      <Td>
        <Status tone={person.status === "active" ? "ok" : "warn"}>
          {t(`status.${person.status}`)}
        </Status>
      </Td>
      <Td>
        <IconButton
          icon={open ? "chevron-down" : "chevron-right"}
          label={t("table.toggle")}
          aria-expanded={open}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
        />
      </Td>
    </Tr>
  );
}

/** ADR 0398 — a bookmarked link on an instance without a directory source. */
function DirectoryNotSetUp() {
  const t = useTranslations("directory");
  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        breadcrumbs={[
          { label: t("page.section") },
          { label: t("page.title"), href: DIRECTORY_PATH },
        ]}
      />
      <NotSetUp />
    </Page>
  );
}

export function DirectoryScreen() {
  return useHasCapability("entraDirectory") ? (
    <DirectoryContent />
  ) : (
    <DirectoryNotSetUp />
  );
}

function DirectoryContent() {
  const t = useTranslations("directory");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [syncingTenant, setSyncingTenant] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<unknown>(undefined);
  const [more, setMore] = useState<{
    key: string;
    people: DirectoryPerson[];
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<unknown>(undefined);

  const term = useDebounced(search.trim(), SEARCH_DELAY_MS);
  const query = {
    ...(term ? { search: term } : {}),
    ...(status !== "all" ? { status } : {}),
  };
  const requestKey = `${term}:${status}`;
  const directory = useResource(
    () => listDirectory(query).then((page) => ({ page, key: requestKey })),
    [requestKey],
  );
  const page =
    directory.data?.key === requestKey ? directory.data.page : undefined;
  const extra = more?.key === requestKey ? more.people : [];
  const people = page ? [...page.people, ...extra] : undefined;
  const syncRunning = page?.sources.some((source) => source.running) ?? false;

  useEffect(() => {
    if (!syncRunning) return;
    const timer = setTimeout(() => void directory.reload(), SYNC_POLL_MS);
    return () => clearTimeout(timer);
  });

  const sync = async (tenantId: string) => {
    setSyncingTenant(tenantId);
    setSyncError(undefined);
    await syncDirectory(tenantId)
      .then(() => directory.reload())
      .catch((cause: unknown) => setSyncError(cause));
    setSyncingTenant(null);
  };

  const loadMore = async () => {
    if (!people) return;
    setLoadingMore(true);
    setMoreError(undefined);
    await listDirectory({ ...query, offset: people.length })
      .then((next) => {
        setMore({ key: requestKey, people: [...extra, ...next.people] });
        return next;
      })
      .catch((cause: unknown) => setMoreError(cause));
    setLoadingMore(false);
  };

  const filtered = term !== "" || status !== "all";
  const sources = page?.sources;

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        breadcrumbs={[
          { label: t("page.section") },
          { label: t("page.title"), href: DIRECTORY_PATH },
        ]}
        description={t("page.description")}
        {...(page
          ? {
              situation: {
                context: t("situation.count", { count: page.total }),
              },
            }
          : {})}
      />
      {directory.error != null && !page ? (
        <ErrorBlock
          title={t("error.list")}
          error={directory.error}
          onRetry={() => void directory.reload()}
        />
      ) : (
        <>
          <Pane title={t("sources.title")} pad={16} gap={12}>
            <Stack>
              {!sources && <Hint>{t("sources.loading")}</Hint>}
              {sources?.length === 0 && <Hint>{t("sources.none")}</Hint>}
              {sources?.map((source) => (
                <SourceRow
                  key={`${source.source}:${source.tenantId}`}
                  source={source}
                  syncing={syncingTenant === source.tenantId}
                  onSync={() => void sync(source.tenantId)}
                />
              ))}
              {syncError != null && (
                <ErrorBlock error={syncError} what={t("error.sync")} />
              )}
            </Stack>
          </Pane>
          <Row gap={12}>
            <SearchInput
              label={t("filter.search")}
              placeholder={t("filter.search_placeholder")}
              className="w-300"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setOpenId(null);
              }}
            />
            <Segmented<StatusFilter>
              aria-label={t("filter.status")}
              value={status}
              onChange={(value) => {
                setStatus(value);
                setOpenId(null);
              }}
              options={[
                { value: "all", label: t("filter.all") },
                { value: "active", label: t("status.active") },
                { value: "deprovisioned", label: t("status.deprovisioned") },
              ]}
            />
            <Spacer />
          </Row>
          {people?.length === 0 ? (
            <EmptyState
              message={filtered ? t("empty.filtered") : t("empty.none")}
            />
          ) : (
            <Pane flush>
              <TableScroll>
                <Table rowHeight={52}>
                  <thead>
                    <tr>
                      <Th>{t("table.person")}</Th>
                      <Th className="w-160">{t("table.status")}</Th>
                      <Th className="w-60" aria-label={t("table.toggle")} />
                    </tr>
                  </thead>
                  <tbody>
                    {!people && <TableSkeletonRows rows={5} columns={3} />}
                    {people?.map((person) => (
                      <PersonRow
                        key={person.id}
                        person={person}
                        open={person.id === openId}
                        onToggle={() =>
                          setOpenId((current) =>
                            current === person.id ? null : person.id,
                          )
                        }
                      />
                    ))}
                  </tbody>
                </Table>
              </TableScroll>
            </Pane>
          )}
          {moreError != null && (
            <ErrorBlock error={moreError} onRetry={() => void loadMore()} />
          )}
          {page && people && people.length < page.total && (
            <LoadMore loading={loadingMore} onClick={() => void loadMore()} />
          )}
        </>
      )}
    </Page>
  );
}
