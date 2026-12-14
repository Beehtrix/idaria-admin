"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import {
  Checkbox,
  Code,
  Fact,
  FactGrid,
  Hint,
  InlineNotice,
  Pane,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";

import type {
  AttributedRelation,
  BlueprintInventory,
  ContestedRelation,
  CountedRelation,
  IncludableRelation,
  InventoryWarning,
  KernelTableInventory,
  PluginMemoryTree,
} from "./plugin-data-api";
import { evidenceKey, INVENTORY_WARNING_CODES } from "./plugin-data-model";

/** Plugin ids inside a sentence, in mono. */
const monoIds = {
  code: (chunks: ReactNode) => <Code color="text">{chunks}</Code>,
};

/** A count, „≈“ when estimated, a dash for views and sequences. */
export function RowCount({
  relation,
}: {
  relation: Pick<CountedRelation, "rows" | "estimated" | "kind">;
}) {
  const t = useTranslations("plugin_data");
  if (relation.kind === "view" || relation.kind === "sequence") {
    return <span className="text-meta">{t("rows.none")}</span>;
  }
  if (relation.rows === null) {
    return <span className="text-meta">{t("rows.unknown")}</span>;
  }
  return (
    <span className="tabular-nums">
      {t(relation.estimated ? "rows.estimated" : "rows.exact", {
        count: relation.rows,
      })}
    </span>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Pane flush title={title} description={description}>
      {children}
    </Pane>
  );
}

export function RelationsSection({
  relations,
}: {
  relations: AttributedRelation[];
}) {
  const t = useTranslations("plugin_data");
  if (relations.length === 0) return null;
  const estimated = relations.some((r) => r.estimated);
  return (
    <Section
      title={t("relations.title")}
      description={t("relations.description")}
    >
      <TableScroll>
        <Table>
          <thead>
            <tr>
              <Th>{t("relations.column_name")}</Th>
              <Th className="w-200">{t("relations.column_kind")}</Th>
              <Th className="w-140" align="right">
                {t("relations.column_rows")}
              </Th>
              <Th className="w-200">{t("relations.column_evidence")}</Th>
            </tr>
          </thead>
          <tbody>
            {relations.map((r) => (
              <tr key={r.name}>
                <Td>
                  <Code color="ink">{r.name}</Code>
                </Td>
                <Td>{t(`kind.${r.kind}`)}</Td>
                <Td align="right">
                  <RowCount relation={r} />
                </Td>
                <Td>
                  {t(evidenceKey(r.evidence) ?? "relations.evidence_unknown")}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      {estimated && (
        <div className="px-16 pb-14">
          <Hint>{t("relations.estimated_hint")}</Hint>
        </div>
      )}
    </Section>
  );
}

/**
 * Relations kept unless the administrator includes them one by one: unattributed
 * names under the prefix, and tables the migrations created outside it.
 * Unchecked by default; each check asks the kernel for a new preview.
 */
export function SelectableSection({
  group,
  relations,
  include,
  disabled,
  onToggle,
}: {
  group: "unattributed" | "outside_prefix";
  relations: IncludableRelation[];
  include: readonly string[];
  disabled: boolean;
  onToggle: (name: string, on: boolean) => void;
}) {
  const t = useTranslations("plugin_data");
  if (relations.length === 0) return null;
  return (
    <Section
      title={t(`${group}.title`)}
      description={t(`${group}.description`)}
    >
      <TableScroll>
        <Table>
          <thead>
            <tr>
              <Th className="w-120">{t(`${group}.column_select`)}</Th>
              <Th>{t("relations.column_name")}</Th>
              <Th className="w-200">{t("relations.column_kind")}</Th>
              <Th className="w-140" align="right">
                {t("relations.column_rows")}
              </Th>
            </tr>
          </thead>
          <tbody>
            {relations.map((r) => {
              const others = r.also_prefix_of;
              const evidence = evidenceKey(r.evidence);
              return (
                <tr key={r.name}>
                  <Td>
                    <Checkbox
                      aria-label={t(`${group}.select`, { name: r.name })}
                      checked={include.includes(r.name)}
                      disabled={disabled}
                      onChange={(event) =>
                        onToggle(r.name, event.target.checked)
                      }
                    />
                  </Td>
                  <Td>
                    <Code color="ink">{r.name}</Code>
                    {evidence && (
                      <span className="block text-12 text-meta">
                        {t("unattributed.evidence", { evidence: t(evidence) })}
                      </span>
                    )}
                    {others.length > 0 && (
                      <span className="block text-12 text-meta">
                        {t.rich("unattributed.also_prefix_of", {
                          plugins: others.join(", "),
                          ...monoIds,
                        })}
                      </span>
                    )}
                  </Td>
                  <Td>{t(`kind.${r.kind}`)}</Td>
                  <Td align="right">
                    <RowCount relation={r} />
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </TableScroll>
      <div className="px-16 pb-14">
        <Hint>{t("unattributed.risk")}</Hint>
      </div>
    </Section>
  );
}

const CONTEST_REASONS: ReadonlySet<string> = new Set([
  "claimed",
  "foreign_prefix",
  "installed_prefix",
  "unreadable_migrations",
]);

/** An unknown reason (a newer kernel) falls back to the plain claim. */
function contestKey(relation: ContestedRelation): string {
  return CONTEST_REASONS.has(relation.reason)
    ? `contested.reason_${relation.reason}`
    : "contested.claimed_by";
}

export function ContestedSection({
  relations,
}: {
  relations: ContestedRelation[];
}) {
  const t = useTranslations("plugin_data");
  if (relations.length === 0) return null;
  return (
    <Section
      title={t("contested.title")}
      description={t("contested.description")}
    >
      <TableScroll>
        <Table>
          <tbody>
            {relations.map((r) => (
              <tr key={r.name}>
                <Td>
                  <Code color="ink">{r.name}</Code>
                  <span className="block text-12 text-meta">
                    {t.rich(contestKey(r), {
                      plugins: r.claimed_by.join(", "),
                      ...monoIds,
                    })}
                  </span>
                </Td>
                <Td className="w-200">{t(`kind.${r.kind}`)}</Td>
                <Td className="w-140">
                  <Status tone="rest">{t("contested.stays")}</Status>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Section>
  );
}

/** ADR 0426 D2 — the plugin's stored person-data declaration. It outlives
 *  the uninstall and goes only with a purge. */
export function DeclarationsSection({ rows }: { rows: number }) {
  const t = useTranslations("plugin_data");
  if (rows === 0) return null;
  return (
    <Pane title={t("declarations.title")} pad={16}>
      <Stack gap={6}>
        <span className="text-14 leading-[1.5] text-text tabular-nums">
          {t("declarations.rows", { count: rows })}
        </span>
        <Hint>{t("declarations.description")}</Hint>
      </Stack>
    </Pane>
  );
}

export function BlueprintSection({
  blueprint,
}: {
  blueprint: BlueprintInventory;
}) {
  const t = useTranslations("plugin_data");
  if (!blueprint.schema_exists && blueprint.roles.length === 0) return null;
  const shared = blueprint.shared_with.length > 0;
  return (
    <Pane title={t("blueprint.title")} pad={16}>
      <Stack>
        <FactGrid columns={3}>
          <Fact label={t("blueprint.schema")}>
            {blueprint.schema_exists ? (
              <Code color="ink">{blueprint.schema}</Code>
            ) : (
              t("blueprint.none")
            )}
          </Fact>
          <Fact label={t("blueprint.relations")}>
            <span className="tabular-nums">{blueprint.relations.length}</span>
          </Fact>
          <Fact label={t("blueprint.roles")}>
            {blueprint.roles.length > 0 ? (
              <Code color="ink">{blueprint.roles.join(", ")}</Code>
            ) : (
              t("blueprint.none")
            )}
          </Fact>
        </FactGrid>
        {shared ? (
          <Status tone="rest">
            {t("blueprint.shared", {
              plugins: blueprint.shared_with.join(", "),
            })}
          </Status>
        ) : (
          <Hint>{t("blueprint.dropped")}</Hint>
        )}
        {blueprint.agents_stay_disabled && (
          <InlineNotice tone="warn" title={t("blueprint.agents_title")}>
            {t("blueprint.agents_body")}
          </InlineNotice>
        )}
      </Stack>
    </Pane>
  );
}

export function KernelTablesSection({
  tables,
}: {
  tables: KernelTableInventory[];
}) {
  const t = useTranslations("plugin_data");
  const withRows = tables.filter(
    (table) => table.rows === null || table.rows > 0,
  );
  if (withRows.length === 0) return null;
  const files = withRows.some((table) => table.holds_object_files === true);
  return (
    <Section
      title={t("kernel_tables.title")}
      description={t("kernel_tables.description")}
    >
      <TableScroll>
        <Table>
          <tbody>
            {withRows.map((table) => (
              <tr key={table.name}>
                <Td>
                  <Code color="ink">{table.name}</Code>
                  {table.holds_object_files && (
                    <span className="block text-12 text-meta">
                      {t("kernel_tables.object_files")}
                    </span>
                  )}
                </Td>
                <Td className="w-200">
                  <Status tone="rest">{t("kernel_tables.rows_only")}</Status>
                </Td>
                <Td className="w-140" align="right">
                  <RowCount relation={{ ...table, kind: "table" }} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
      {files && (
        <div className="px-16 pb-14">
          <Hint>{t("kernel_tables.object_files_hint")}</Hint>
        </div>
      )}
    </Section>
  );
}

export function MemorySection({ trees }: { trees: PluginMemoryTree[] }) {
  const t = useTranslations("plugin_data");
  if (trees.length === 0) return null;
  return (
    <Section title={t("memory.title")} description={t("memory.description")}>
      <TableScroll>
        <Table>
          <tbody>
            {trees.map((tree) => (
              <tr key={tree.path}>
                <Td>
                  <Code color="ink">{tree.path}</Code>
                </Td>
                <Td className="w-240">{t(`memory.kind_${tree.kind}`)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Section>
  );
}

/**
 * The inventory's notes. The kernel reports `known_ids_incomplete` and
 * `memory_unavailable` both as a flag and as a warning; each is shown once.
 */
export function InventoryWarnings({
  warnings: listed,
  knownIdsIncomplete,
  memoryUnavailable,
}: {
  warnings: InventoryWarning[];
  knownIdsIncomplete: boolean;
  memoryUnavailable: boolean;
}) {
  const t = useTranslations("plugin_data");
  const flagged = [
    ...(knownIdsIncomplete ? ["known_ids_incomplete"] : []),
    ...(memoryUnavailable ? ["memory_unavailable"] : []),
  ]
    .filter((code) => !listed.some((w) => w.code === code))
    .map((code) => ({ code }));
  const warnings: InventoryWarning[] = [...flagged, ...listed];
  if (warnings.length === 0) return null;
  return (
    <InlineNotice tone="warn" title={t("warning.title")}>
      <Stack gap={4}>
        {warnings.map((warning, index) => (
          <span key={`${warning.code}:${String(index)}`}>
            {INVENTORY_WARNING_CODES.has(warning.code)
              ? t(`warning.${warning.code}`)
              : t("warning.unknown")}
            {(warning.file ?? warning.name) && (
              <>
                {" "}
                <Code color="text">{warning.file ?? warning.name}</Code>
              </>
            )}
          </span>
        ))}
      </Stack>
    </InlineNotice>
  );
}
