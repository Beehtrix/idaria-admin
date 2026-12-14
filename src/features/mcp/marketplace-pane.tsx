"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  Button,
  Card,
  Code,
  DegradedSection,
  EmptyState,
  Hint,
  InlineNotice,
  Mono,
  Row,
  SearchInput,
  Segmented,
  SkeletonLines,
  Spacer,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import {
  importMcpServerFromSource,
  listMcpSources,
  type McpCatalogEntry,
  type McpCatalogScope,
  searchMcpCatalog,
} from "@/lib/core/agent-builder";
import { ApiError } from "@/lib/core/api";
import { supportDetail } from "@/lib/core/scan-failure";
import { useResource } from "@/lib/use-resource";

import { McpError } from "./mcp-error";
import { safeHttpUrl } from "./mcp-lib";
import { importRefusalText } from "./server-config-lib";
import { ProvenanceMark } from "./server-provenance-mark";

const SEARCH_DELAY_MS = 400;
const SKELETON_CARDS = [0, 1, 2, 3, 4, 5];

type FailureKind = "timeout" | "unreachable" | "blocked" | "generic";

function failureKind(error: unknown): FailureKind {
  if (!(error instanceof ApiError)) return "generic";
  if (error.code === "timeout") return "timeout";
  if (error.code === "blocked_host") return "blocked";
  if (error.code === "transport_failed") return "unreachable";
  return "generic";
}

function CatalogCard({
  entry,
  busy,
  onConnect,
}: {
  entry: McpCatalogEntry;
  busy: boolean;
  onConnect: () => void;
}) {
  const t = useTranslations("mcp");
  const remote = entry.transport === "http" || entry.transport === "sse";
  const source = safeHttpUrl(entry.sourceUrl);
  return (
    <Card>
      <Stack gap={8} className="h-full">
        <Row justify="between" gap={8}>
          <span className="min-w-0 truncate text-14 font-medium text-ink">
            {entry.name}
          </span>
          {entry.version && (
            <Mono size={12} color="meta">
              {entry.version}
            </Mono>
          )}
        </Row>
        <ProvenanceMark provenance="mcp_source" />
        {entry.description && (
          <span className="line-clamp-3 text-13 leading-[1.45] text-text">
            {entry.description}
          </span>
        )}
        <Row gap={10}>
          {entry.transport ? (
            <Code size={12} color="text">
              {entry.transport}
            </Code>
          ) : (
            <Hint>{t("marketplace.browse_only")}</Hint>
          )}
          {entry.transportDeprecated && <Hint>{t("status.deprecated")}</Hint>}
          {entry.license ? (
            <Hint>{entry.license}</Hint>
          ) : (
            <Status tone="warn">{t("marketplace.unlicensed")}</Status>
          )}
          {entry.author && <Hint>{entry.author}</Hint>}
          {source && (
            <TextLink href={source} external icon="external">
              {t("server.source_link")}
            </TextLink>
          )}
        </Row>
        <Spacer />
        <Row justify="between" gap={8}>
          <Hint>
            {remote && t("marketplace.auth_remote")}
            {entry.transport === "stdio" && t("marketplace.auth_local")}
          </Hint>
          <Button
            size={32}
            loading={busy}
            disabled={!entry.transport}
            onClick={onConnect}
          >
            {t("button.connect")}
          </Button>
        </Row>
      </Stack>
    </Card>
  );
}

export function MarketplacePane({
  onImported,
  onOpenServer,
}: {
  onImported: () => Promise<void>;
  onOpenServer: (id: string) => void;
}) {
  const t = useTranslations("mcp");
  const sources = useResource(
    () => listMcpSources().then((r) => r.sources),
    [],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<McpCatalogEntry[] | null>(null);
  const [appliedQuery, setAppliedQuery] = useState("");
  const [scope, setScope] = useState<McpCatalogScope>("source");
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<unknown>();
  const [connecting, setConnecting] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<unknown>();
  const [imported, setImported] = useState<{ id: string; name: string }>();
  // Only the newest request may paint. Older answers can land later.
  const sequence = useRef(0);

  const list = sources.data ?? [];
  const selected = list.some((entry) => entry.id === picked)
    ? picked
    : (list[0]?.id ?? null);
  const active = list.find((entry) => entry.id === selected);

  const search = useCallback(
    async (
      mcpSourceId: string,
      term: string,
      options?: { refresh?: boolean; signal?: AbortSignal },
    ) => {
      const mine = ++sequence.current;
      setLoading(true);
      setFailure(undefined);
      await searchMcpCatalog(mcpSourceId, term, options)
        .then((found) => {
          if (sequence.current !== mine) return found;
          setEntries(found.entries);
          setScope(found.scope ?? "source");
          setAppliedQuery(term);
          return found;
        })
        .catch((cause: unknown) => {
          // Our own abort is not a source problem.
          if (options?.signal?.aborted || sequence.current !== mine) return;
          setEntries(null);
          setFailure(cause);
        });
      if (sequence.current === mine) setLoading(false);
    },
    [],
  );

  useEffect(() => {
    if (!selected) return undefined;
    const term = query.trim();
    const controller = new AbortController();
    const timer = setTimeout(
      () => void search(selected, term, { signal: controller.signal }),
      term === "" ? 0 : SEARCH_DELAY_MS,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [selected, query, search]);

  const connect = async (entry: McpCatalogEntry) => {
    if (!selected) return;
    setConnecting(entry.id);
    setConnectError(undefined);
    await importMcpServerFromSource(selected, entry.id)
      .then(async (server) => {
        setImported({ id: server.id, name: server.name });
        await onImported();
        return server;
      })
      .catch((cause: unknown) => setConnectError(cause));
    setConnecting(null);
  };

  const refresh = () => {
    if (selected) void search(selected, query.trim(), { refresh: true });
  };

  if (sources.error && !sources.data) {
    return (
      <DegradedSection
        title={t("tab.marketplace")}
        reason={t("error.sources_failed")}
        onRetry={() => void sources.reload()}
      />
    );
  }

  const kind = failure === undefined ? null : failureKind(failure);
  const sourceName = active?.name ?? "";

  return (
    <Stack gap={16}>
      <Row gap={8}>
        <SearchInput
          label={t("marketplace.search")}
          className="w-300"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query !== "" && (
          <Button variant="ghost" size={32} onClick={() => setQuery("")}>
            {t("button.clear")}
          </Button>
        )}
        <Spacer />
        <Button variant="ghost" size={32} href="/system/plugin-sources?tab=mcp">
          {t("marketplace.manage")}
        </Button>
      </Row>

      {list.length > 0 && selected && (
        <div>
          <Segmented
            aria-label={t("marketplace.source")}
            value={selected}
            onChange={(value) => {
              setPicked(value);
              setEntries(null);
              setImported(undefined);
              // The old source's error must not carry the new one's name.
              setFailure(undefined);
            }}
            options={list.map((entry) => ({
              value: entry.id,
              label: entry.name,
            }))}
          />
        </div>
      )}

      {imported && (
        <InlineNotice
          tone="info"
          title={t("marketplace.imported_title", { name: imported.name })}
          onDismiss={() => setImported(undefined)}
          actions={
            <TextLink
              onClick={() => onOpenServer(imported.id)}
              icon="arrow-right"
            >
              {t("marketplace.open_server")}
            </TextLink>
          }
        >
          {t("marketplace.imported_text")}
        </InlineNotice>
      )}
      {Boolean(connectError) && (
        <McpError
          error={connectError}
          {...importRefusalText(connectError, t)}
        />
      )}

      {sources.data && list.length === 0 && (
        <EmptyState
          message={t("empty.no_sources")}
          hint={t("empty.no_sources_hint")}
        />
      )}

      {kind && (
        <McpError
          error={failure}
          what={t(`marketplace.failure_${kind}`, { name: sourceName })}
          todo={
            kind === "generic"
              ? undefined
              : t(`marketplace.failure_${kind}_hint`)
          }
          details={supportDetail(failure)}
          onRetry={kind === "blocked" ? undefined : refresh}
        />
      )}

      {!kind && entries === null && list.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-12">
          {SKELETON_CARDS.map((index) => (
            <Card key={index}>
              <SkeletonLines />
            </Card>
          ))}
        </div>
      )}

      {!kind && entries?.length === 0 && (
        <EmptyState
          message={
            appliedQuery
              ? t("marketplace.nothing_for", { query: appliedQuery })
              : t("marketplace.nothing")
          }
          hint={t("marketplace.nothing_hint")}
        />
      )}

      {!kind && entries && entries.length > 0 && (
        <Stack gap={12}>
          <Row gap={12}>
            <Hint>
              {appliedQuery
                ? t("marketplace.count_for", {
                    count: entries.length,
                    query: appliedQuery,
                    name: sourceName,
                  })
                : t("marketplace.count", {
                    count: entries.length,
                    name: sourceName,
                  })}
            </Hint>
            <Button
              variant="ghost"
              size={32}
              icon="refresh"
              loading={loading}
              onClick={refresh}
            >
              {t("button.refresh")}
            </Button>
            {scope === "cached-page" && appliedQuery && (
              <Status tone="warn">{t("marketplace.cached_page")}</Status>
            )}
            <Spacer />
            <Hint>{t("marketplace.import_hint")}</Hint>
          </Row>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-12">
            {entries.map((entry) => (
              <CatalogCard
                key={entry.id}
                entry={entry}
                busy={connecting === entry.id}
                onConnect={() => void connect(entry)}
              />
            ))}
          </div>
        </Stack>
      )}
    </Stack>
  );
}
