"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Code } from "@/components/ui";

import type { DataSummary } from "./plugin-data-model";

/** The parts of a summary, one short line each, in a fixed order. */
function useSummaryParts(summary: DataSummary): ReactNode[] {
  const t = useTranslations("plugin_data");
  const parts: ReactNode[] = [];
  if (summary.tables > 0) {
    const rows = t(
      summary.estimated ? "summary.rows_estimated" : "summary.rows",
      {
        count: summary.rows,
      },
    );
    parts.push(t("summary.tables", { count: summary.tables, rows }));
  }
  if (summary.blueprintSchema !== null) {
    parts.push(
      t.rich("summary.blueprint", {
        schema: summary.blueprintSchema,
        code: (chunks) => <Code color="text">{chunks}</Code>,
      }),
    );
  }
  if (summary.kernelTables > 0) {
    parts.push(t("summary.kernel_tables", { count: summary.kernelTables }));
  }
  if (summary.objectFiles) parts.push(t("summary.object_files"));
  if (summary.memoryTrees > 0) {
    parts.push(t("summary.memory", { count: summary.memoryTrees }));
  }
  return parts;
}

/** What a plugin keeps: tables (rows), blueprint schema, idaria tables,
 *  attachments, memory. Renders nothing for an empty summary. */
export function DataSummaryList({ summary }: { summary: DataSummary }) {
  const parts = useSummaryParts(summary);
  if (parts.length === 0) return null;
  return (
    <ul className="m-0 flex list-disc flex-col gap-4 pl-18 text-14 leading-[1.5] text-text tabular-nums">
      {parts.map((part, index) => (
        <li key={index}>{part}</li>
      ))}
    </ul>
  );
}
