"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Code,
  EmptyState,
  InlineNotice,
  Page,
  PageHeader,
  Skeleton,
  Stack,
  TextLink,
} from "@/components/ui";
import { useResource } from "@/lib/use-resource";

import { pluginHref } from "../plugins-api";
import {
  BlueprintSection,
  ContestedSection,
  DeclarationsSection,
  InventoryWarnings,
  KernelTablesSection,
  MemorySection,
  RelationsSection,
  SelectableSection,
} from "./inventory-sections";
import {
  getPluginData,
  type PluginDataInventory,
  type PluginDataPurgeResult,
} from "./plugin-data-api";
import { PluginDataError } from "./plugin-data-error";
import {
  declarationRows,
  hasAnyData,
  previewMatches,
  toggledInclude,
} from "./plugin-data-model";
import { PLUGIN_DATA_PATH, pluginDataHref } from "./plugin-data-paths";
import { PurgePane } from "./purge-pane";
import { PurgeResult } from "./purge-result";

function Inventory({
  inventory,
  include,
  busy,
  onToggle,
}: {
  inventory: PluginDataInventory;
  include: readonly string[];
  busy: boolean;
  onToggle: (name: string, on: boolean) => void;
}) {
  const t = useTranslations("plugin_data");
  const selectable = !inventory.installed && !busy;
  if (!hasAnyData(inventory))
    return <EmptyState message={t("detail.nothing")} />;
  return (
    <Stack gap={16}>
      <RelationsSection relations={inventory.relations} />
      <SelectableSection
        group="unattributed"
        relations={inventory.unattributed}
        include={include}
        disabled={!selectable}
        onToggle={onToggle}
      />
      <SelectableSection
        group="outside_prefix"
        relations={inventory.named_outside_prefix}
        include={include}
        disabled={!selectable}
        onToggle={onToggle}
      />
      <ContestedSection relations={inventory.contested} />
      <BlueprintSection blueprint={inventory.blueprint} />
      <KernelTablesSection tables={inventory.kernel_tables} />
      <MemorySection trees={inventory.memory} />
      <DeclarationsSection rows={declarationRows(inventory)} />
    </Stack>
  );
}

function Notices({ inventory }: { inventory: PluginDataInventory }) {
  const t = useTranslations("plugin_data");
  return (
    <>
      {inventory.installed && (
        <InlineNotice
          tone="info"
          title={t("detail.installed_title")}
          actions={
            <TextLink href={pluginHref(inventory.plugin_id)} icon="arrow-right">
              {t("detail.to_plugin")}
            </TextLink>
          }
        >
          {t("detail.installed_body")}
        </InlineNotice>
      )}
      {inventory.package_missing && (
        <InlineNotice tone="warn" title={t("detail.package_missing_title")}>
          {t("detail.package_missing_body")}
        </InlineNotice>
      )}
      <InventoryWarnings
        warnings={inventory.warnings}
        knownIdsIncomplete={inventory.known_ids_incomplete}
        memoryUnavailable={inventory.memory_unavailable}
      />
    </>
  );
}

/**
 * #2574 (ADR 0425, D6) — what one plugin id left, and the delete. Every
 * change of the selection asks the kernel for a new preview; the delete
 * waits for the preview of exactly that selection.
 */
export function PluginDataDetail({ pluginId }: { pluginId: string }) {
  const t = useTranslations("plugin_data");
  const [include, setInclude] = useState<string[]>([]);
  const [result, setResult] = useState<PluginDataPurgeResult | null>(null);
  const key = include.join(",");
  const preview = useResource(
    () => getPluginData(pluginId, include),
    // `include` is read through `key`: same names, same request.
    [pluginId, key],
  );
  const data = preview.data;
  const fresh =
    data !== undefined &&
    !preview.loading &&
    preview.error === undefined &&
    previewMatches(data.inventory, include);

  const reload = (resetSelection: boolean) => {
    if (resetSelection && include.length > 0) setInclude([]);
    else void preview.reload();
  };

  const body = () => {
    if (result) return <PurgeResult result={result} />;
    if (preview.error !== undefined && !fresh) {
      return (
        <PluginDataError
          error={preview.error}
          title={t("detail.load_failed")}
          onReload={() => reload(true)}
          onRetry={() => void preview.reload()}
        />
      );
    }
    if (!data) {
      return (
        <Stack>
          <Skeleton height={44} />
          <Skeleton height={120} />
        </Stack>
      );
    }
    const { inventory } = data;
    return (
      <Stack gap={16}>
        <Notices inventory={inventory} />
        <Inventory
          inventory={inventory}
          include={include}
          busy={preview.loading}
          onToggle={(name, on) =>
            setInclude((current) => toggledInclude(current, name, on))
          }
        />
        {!inventory.installed && hasAnyData(inventory) && (
          <PurgePane
            pluginId={pluginId}
            preview={data}
            fresh={fresh}
            onReload={reload}
            onDeleted={setResult}
          />
        )}
      </Stack>
    );
  };

  return (
    <Page>
      <PageHeader
        title={<span className="font-mono">{pluginId}</span>}
        breadcrumbs={[
          { label: t("page.section") },
          { label: t("page.plugins"), href: "/capabilities/plugins" },
          { label: t("page.title"), href: PLUGIN_DATA_PATH },
          { label: pluginId, href: pluginDataHref(pluginId) },
        ]}
        description={t("page.never")}
        {...(data
          ? {
              meta: (
                <span className="text-13 text-meta">
                  {t("detail.prefix")}{" "}
                  <Code color="text">{data.inventory.table_prefix}</Code>
                </span>
              ),
            }
          : {})}
      />
      {body()}
    </Page>
  );
}
