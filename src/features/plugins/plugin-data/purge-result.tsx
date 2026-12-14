"use client";

import { useTranslations } from "next-intl";

import { Code, InlineNotice, Pane, Stack, TextLink } from "@/components/ui";

import type { PluginDataPurgeResult } from "./plugin-data-api";
import { PLUGIN_DATA_PATH } from "./plugin-data-paths";

/** What a purge left after the commit: memory and attachments, counts only. */
export function hasLeftAfterCommit(result: PluginDataPurgeResult): boolean {
  return (
    result.memory.failed.length > 0 ||
    result.memory_unavailable === true ||
    result.objects.failed > 0 ||
    result.objects.not_deleted > 0 ||
    result.objects.skipped > 0 ||
    result.followup_audit_failed === true
  );
}

function Leftovers({ result }: { result: PluginDataPurgeResult }) {
  const t = useTranslations("plugin_data");
  return (
    <InlineNotice tone="warn" title={t("result.partial_title")}>
      <Stack gap={6}>
        <span>{t("result.partial_body")}</span>
        {result.memory_unavailable === true && (
          <span>{t("result.memory_unavailable")}</span>
        )}
        {result.memory.failed.length > 0 && (
          <Stack gap={2}>
            <span>{t("result.memory_failed")}</span>
            {result.memory.failed.map((path) => (
              <Code key={path} color="text">
                {path}
              </Code>
            ))}
          </Stack>
        )}
        {result.objects.failed > 0 && (
          <span>
            {t("result.objects_failed", { count: result.objects.failed })}
          </span>
        )}
        {result.objects.not_deleted > 0 && (
          <span>
            {t("result.objects_not_deleted", {
              count: result.objects.not_deleted,
            })}
          </span>
        )}
        {result.objects.skipped > 0 && (
          <span>
            {t("result.objects_skipped", { count: result.objects.skipped })}
          </span>
        )}
        {result.followup_audit_failed === true && (
          <span>{t("result.followup_audit_failed")}</span>
        )}
      </Stack>
    </InlineNotice>
  );
}

export function PurgeResult({ result }: { result: PluginDataPurgeResult }) {
  const t = useTranslations("plugin_data");
  const lines = [
    result.dropped.length > 0 &&
      t("result.dropped", { count: result.dropped.length }),
    result.emptied_kernel_tables.length > 0 &&
      t("result.emptied", { count: result.emptied_kernel_tables.length }),
    result.blueprint_dropped && t("result.blueprint"),
    result.memory.deleted.length > 0 &&
      t("result.memory", { count: result.memory.deleted.length }),
    result.objects.deleted > 0 &&
      t("result.objects", { count: result.objects.deleted }),
    (result.person_data_declarations_deleted ?? 0) > 0 &&
      t("result.declarations", {
        count: result.person_data_declarations_deleted ?? 0,
      }),
  ].filter((line): line is string => typeof line === "string");
  return (
    <Pane title={t("result.title")} tone="ok" pad={16}>
      <Stack>
        {lines.length > 0 && (
          <ul className="m-0 flex list-disc flex-col gap-4 pl-18 text-14 leading-[1.5] text-text tabular-nums">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {hasLeftAfterCommit(result) && <Leftovers result={result} />}
        <TextLink href={PLUGIN_DATA_PATH} icon="arrow-right">
          {t("detail.to_list")}
        </TextLink>
      </Stack>
    </Pane>
  );
}
