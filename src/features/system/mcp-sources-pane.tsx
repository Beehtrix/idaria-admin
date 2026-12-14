"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ConfirmAction,
  EmptyState,
  ErrorBlock,
  Field,
  Hint,
  Pane,
  SecretInput,
  Skeleton,
  Stack,
  Table,
  TableScroll,
  Td,
  TextInput,
  Th,
  Tr,
} from "@/components/ui";
import { McpError } from "@/features/mcp/mcp-error";
import {
  addMcpSource,
  deleteMcpSource,
  listMcpSources,
} from "@/lib/core/agent-builder";
import { useResource } from "@/lib/use-resource";

/** Catalogs the MCP marketplace searches. At least one stays configured. */
export function McpSourcesPane() {
  const t = useTranslations("mcp");
  const tSources = useTranslations("system_plugin_sources");
  const resource = useResource(
    () => listMcpSources().then((result) => result.sources),
    [],
  );
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<unknown>(undefined);

  const add = async () => {
    setAdding(true);
    setAddError(undefined);
    await addMcpSource({
      name: name.trim(),
      url: url.trim(),
      ...(token.trim()
        ? { authKind: "bearer" as const, token: token.trim() }
        : {}),
    })
      .then(async (source) => {
        setName("");
        setUrl("");
        setToken("");
        await resource.reload();
        return source;
      })
      .catch((cause: unknown) => setAddError(cause));
    setAdding(false);
  };

  const sources = resource.data;

  return (
    <>
      <Hint>{tSources("page.mcp_hint")}</Hint>
      <Pane title={tSources("add.pane")}>
        <Stack>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1.4fr)_auto] items-end gap-12">
            <Field label={t("field.name")} required>
              <TextInput
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field label={t("field.url")} required>
              <TextInput
                mono
                value={url}
                onChange={(event) => setUrl(event.target.value)}
              />
            </Field>
            <Field label={t("field.token")} qualifier={t("field.optional")}>
              <SecretInput
                value={token}
                onChange={(event) => setToken(event.target.value)}
              />
            </Field>
            <Button
              variant="primary"
              loading={adding}
              disabled={!name.trim() || !url.trim()}
              onClick={() => void add()}
            >
              {tSources("button.add")}
            </Button>
          </div>
          {Boolean(addError) && <McpError error={addError} />}
        </Stack>
      </Pane>

      {sources === undefined && resource.loading && (
        <Pane flush title={tSources("list.pane")}>
          <Stack gap={14} className="p-16" aria-busy="true">
            <Skeleton height={28} />
            <Skeleton height={28} />
          </Stack>
        </Pane>
      )}
      {sources === undefined && !resource.loading && (
        <ErrorBlock
          title={tSources("list.pane")}
          error={resource.error}
          onRetry={() => void resource.reload()}
        />
      )}
      {sources?.length === 0 && (
        <EmptyState
          title={tSources("list.pane")}
          message={t("empty.no_sources")}
        />
      )}
      {sources && sources.length > 0 && (
        <Pane
          flush
          title={tSources("list.pane")}
          description={tSources("list.hint")}
        >
          <TableScroll>
            <Table rowHeight={52}>
              <thead>
                <tr>
                  <Th>{t("field.name")}</Th>
                  <Th>{t("field.url")}</Th>
                  <Th>{t("field.token")}</Th>
                  <Th />
                </tr>
              </thead>
              <tbody>
                {sources.map((source) => (
                  <Tr key={source.id}>
                    <Td strong>{source.name}</Td>
                    <Td>
                      <span className="font-mono text-13">{source.url}</span>
                    </Td>
                    <Td>
                      {tSources(
                        source.hasToken ? "token.set" : "field.token_none",
                      )}
                    </Td>
                    <Td className="text-right">
                      {sources.length > 1 && (
                        <ConfirmAction
                          level={1}
                          tone="warn"
                          title={t("confirm.remove_source_title", {
                            name: source.name,
                          })}
                          confirmLabel={t("button.remove_source")}
                          onConfirm={() =>
                            deleteMcpSource(source.id).then(() =>
                              resource.reload(),
                            )
                          }
                          trigger={({ start, busy }) => (
                            <Button
                              variant="danger"
                              size={32}
                              loading={busy}
                              onClick={start}
                            >
                              {t("button.remove_source")}
                            </Button>
                          )}
                        >
                          <Hint>{t("confirm.remove_source_text")}</Hint>
                        </ConfirmAction>
                      )}
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </TableScroll>
        </Pane>
      )}
    </>
  );
}
