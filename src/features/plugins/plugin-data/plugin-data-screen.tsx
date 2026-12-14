"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

import {
  Button,
  Code,
  EmptyState,
  Field,
  Hint,
  Page,
  PageHeader,
  Pane,
  Row,
  Stack,
  Status,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  TextInput,
  TextLink,
  Th,
  Tr,
} from "@/components/ui";
import { isValidPluginId } from "@/lib/core/plugin-id";
import { useResource } from "@/lib/use-resource";

import { rowProps } from "../../privacy/row-props";
import {
  type LeftoverPlugin,
  listPluginData,
  type UnknownNamespace,
} from "./plugin-data-api";
import { PluginDataError } from "./plugin-data-error";
import { PLUGIN_DATA_PATH, pluginDataHref } from "./plugin-data-paths";

/**
 * One line per plugin: what its leftover consists of. Row counts are the
 * planner's estimates (the listing never counts exactly). The ledger is named
 * only when no own table or blueprint schema already stands for it.
 */
function useLeftoverText() {
  const t = useTranslations("plugin_data");
  return (entry: LeftoverPlugin): string =>
    [
      entry.relations > 0 && t("count.tables", { count: entry.relations }),
      entry.unattributed > 0 &&
        t("count.unattributed", { count: entry.unattributed }),
      entry.estimated_rows > 0 &&
        t("count.rows", { count: entry.estimated_rows }),
      entry.ledger &&
        entry.relations === 0 &&
        !entry.blueprint_schema &&
        t("count.ledger"),
      entry.blueprint_schema && t("count.blueprint_schema"),
      entry.blueprint_roles > 0 &&
        t("count.blueprint_roles", { count: entry.blueprint_roles }),
      entry.kernel_tables_with_rows > 0 &&
        (entry.owned_rows > 0
          ? t("count.kernel_rows", {
              count: entry.kernel_tables_with_rows,
              rows: entry.owned_rows,
            })
          : t("count.kernel_tables", {
              count: entry.kernel_tables_with_rows,
            })),
      entry.memory_trees > 0 &&
        t("count.memory_trees", { count: entry.memory_trees }),
      (entry.person_data_declarations ?? 0) > 0 &&
        t("count.person_data_declarations", {
          count: entry.person_data_declarations ?? 0,
        }),
    ]
      .filter((part): part is string => typeof part === "string")
      .join(" · ");
}

function LeftoverTable({ plugins }: { plugins: LeftoverPlugin[] | undefined }) {
  const t = useTranslations("plugin_data");
  const router = useRouter();
  const text = useLeftoverText();
  return (
    <Pane flush>
      <TableScroll>
        <Table rowHeight={52} className="min-w-860">
          <thead>
            <tr>
              <Th className="w-320">{t("list.column_plugin")}</Th>
              <Th>{t("list.column_data")}</Th>
              <Th className="w-200">{t("list.column_package")}</Th>
              <Th className="w-140" aria-label={t("list.open")} />
            </tr>
          </thead>
          <tbody>
            {!plugins && <TableSkeletonRows rows={3} columns={4} />}
            {plugins?.map((entry) => (
              <Tr
                key={entry.plugin_id}
                {...rowProps(() =>
                  router.push(pluginDataHref(entry.plugin_id)),
                )}
              >
                <Td strong>
                  <Code color="ink">{entry.plugin_id}</Code>
                </Td>
                <Td>{text(entry)}</Td>
                <Td>
                  {entry.package_missing ? (
                    <Status tone="warn">{t("list.package_missing")}</Status>
                  ) : (
                    <Status tone="rest">{t("list.package_present")}</Status>
                  )}
                </Td>
                <Td>
                  <TextLink
                    href={pluginDataHref(entry.plugin_id)}
                    icon="arrow-right"
                  >
                    {t("list.open")}
                  </TextLink>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Pane>
  );
}

function UnknownNamespaces({ names }: { names: UnknownNamespace[] }) {
  const t = useTranslations("plugin_data");
  if (names.length === 0) return null;
  return (
    <Pane
      flush
      title={t("unknown.title")}
      description={t("unknown.description")}
    >
      <TableScroll>
        <Table>
          <thead>
            <tr>
              <Th>{t("unknown.column_name")}</Th>
              <Th className="w-200">{t("unknown.column_kind")}</Th>
            </tr>
          </thead>
          <tbody>
            {names.map((entry) => (
              <tr key={`${entry.kind}:${entry.name}`}>
                <Td>
                  <Code color="ink">{entry.name}</Code>
                </Td>
                <Td>{t(`unknown.kind_${entry.kind}`)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Pane>
  );
}

/** For a `plg_` name no known id accounts for: the administrator names the id. */
function OpenById() {
  const t = useTranslations("plugin_data");
  const router = useRouter();
  const [id, setId] = useState("");
  const [invalid, setInvalid] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = id.trim();
    if (!isValidPluginId(trimmed)) {
      setInvalid(true);
      return;
    }
    router.push(pluginDataHref(trimmed));
  };
  return (
    <Pane title={t("open_id.title")} pad={16}>
      <form onSubmit={submit}>
        <Row align="end">
          <Field
            label={t("open_id.label")}
            error={invalid ? t("open_id.invalid") : undefined}
          >
            <TextInput
              mono
              className="w-360"
              value={id}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setId(event.target.value);
                setInvalid(false);
              }}
            />
          </Field>
          <Button type="submit" disabled={id.trim().length === 0}>
            {t("open_id.action")}
          </Button>
        </Row>
      </form>
    </Pane>
  );
}

/** #2574 (ADR 0425, D6) — uninstalled plugins that left data behind. */
export function PluginDataScreen() {
  const t = useTranslations("plugin_data");
  const listing = useResource(() => listPluginData(), []);
  const plugins = listing.data?.plugins;

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        breadcrumbs={[
          { label: t("page.section") },
          { label: t("page.plugins"), href: "/capabilities/plugins" },
          { label: t("page.title"), href: PLUGIN_DATA_PATH },
        ]}
        description={t("page.description")}
        {...(plugins
          ? {
              situation: {
                context: t("situation.count", { count: plugins.length }),
              },
            }
          : {})}
      />
      <Hint>{t("page.never")}</Hint>
      {listing.error !== undefined && !listing.data ? (
        <PluginDataError
          error={listing.error}
          title={t("list.load_failed")}
          onRetry={() => void listing.reload()}
        />
      ) : plugins?.length === 0 ? (
        <EmptyState message={t("list.empty")} />
      ) : (
        <LeftoverTable plugins={plugins} />
      )}
      <Stack gap={16}>
        <UnknownNamespaces names={listing.data?.unknown_namespaces ?? []} />
        <OpenById />
      </Stack>
    </Page>
  );
}
