"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  Button,
  EmptyState,
  Hint,
  Page,
  PageHeader,
  Pane,
  SCAN_VERDICTS,
  ScanVerdict,
  type ScanVerdictValue,
  SearchInput,
  Select,
  Skeleton,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  listSkills,
  type SkillNode,
  type SkillVerdict,
} from "@/lib/core/agent-builder";
import { useResource } from "@/lib/use-resource";

import { SkillCreateModal } from "./skill-create-modal";
import { type SkillAcknowledgement, SkillDetail } from "./skill-detail";
import { SkillError } from "./skill-error";
import { SkillImportModal } from "./skill-import-modal";
import { SkillLifecycle } from "./skill-lifecycle";
import { SkillViewTabs } from "./skill-view-tabs";
import { toVerdict } from "./verdict";

type VerdictFilter = ScanVerdictValue | "all";

/** Worst first. Every entry is a `situation.*` message. */
const ATTENTION = ["high_risk", "scan_failed", "flagged"] as const;

function SkillRow({
  skill,
  verdict,
  acknowledged,
  selected,
  onSelect,
}: {
  skill: SkillNode;
  verdict: ScanVerdictValue;
  acknowledged: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex w-full cursor-pointer flex-col gap-4 rounded-control border px-12 py-10 text-left hover:bg-lit",
        selected ? "border-line bg-lit" : "border-transparent bg-transparent",
      )}
    >
      <span
        className={cn(
          "text-14",
          selected ? "font-medium text-ink" : "font-normal text-text",
        )}
      >
        {skill.name}
      </span>
      <span className="flex justify-between gap-8">
        <code className="min-w-0 truncate bg-transparent font-mono text-12 text-meta">
          {skill.slug}
        </code>
        <ScanVerdict verdict={verdict} acknowledged={acknowledged} />
      </span>
    </button>
  );
}

function SkillLibrary() {
  const t = useTranslations("skills");
  const tGlobal = useTranslations("global");
  const skills = useResource(() => listSkills().then((r) => r.skills), []);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<VerdictFilter>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [creating, setCreating] = useState(false);
  // The list only knows the regex verdict. A deep scan can escalate it, and
  // the row must then say what the detail says.
  const [details, setDetails] = useState<Record<string, SkillVerdict>>({});
  const [acknowledgements, setAcknowledgements] = useState<
    Record<string, SkillAcknowledgement>
  >({});

  const verdictOf = (skill: SkillNode) => details[skill.id] ?? skill.verdict;
  const rows = skills.data ?? [];

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows
      .filter(
        (skill) =>
          !needle ||
          `${skill.name} ${skill.slug} ${skill.description ?? ""}`
            .toLowerCase()
            .includes(needle),
      )
      .filter(
        (skill) =>
          filter === "all" ||
          toVerdict((details[skill.id] ?? skill.verdict)?.severity) === filter,
      );
    // `rows` is a fresh array only when the resource changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skills.data, query, filter, details]);

  const selected = rows.find((skill) => skill.id === selectedId) ?? visible[0];
  const empty = skills.data !== undefined && rows.length === 0;

  const open = rows.filter((skill) => !verdictOf(skill)?.acknowledgedAt);
  const withVerdict = (verdict: ScanVerdictValue) =>
    open.filter((skill) => toVerdict(verdictOf(skill)?.severity) === verdict);
  const worst = ATTENTION.find((verdict) => withVerdict(verdict).length > 0);
  const affected = worst ? withVerdict(worst) : [];
  const situation =
    skills.data && !skills.error
      ? {
          context: t("situation.count", { count: rows.length }),
          attention: worst
            ? t(`situation.${worst}`, {
                count: affected.length,
                name: affected[0]?.name ?? "",
              })
            : undefined,
        }
      : undefined;

  return (
    <Page>
      <PageHeader
        title={t("title.page")}
        breadcrumbs={[
          { label: t("breadcrumb.capabilities") },
          { label: t("title.page"), href: "/capabilities/skills" },
        ]}
        situation={situation}
        description={t("text.page_description")}
        actions={
          <>
            <Button icon="upload" onClick={() => setImporting(true)}>
              {t("button.import")}
            </Button>
            <Button
              variant="primary"
              icon="plus"
              onClick={() => setCreating(true)}
            >
              {t("button.create")}
            </Button>
          </>
        }
      />
      <SkillViewTabs view="library" />

      {Boolean(skills.error) && (
        <SkillError
          title={t("title.load_failed")}
          error={skills.error}
          onRetry={() => void skills.reload()}
        />
      )}

      {empty && !skills.error && (
        <EmptyState
          message={t("empty.no_skills")}
          hint={t("empty.no_skills_hint")}
        />
      )}

      {!empty && (skills.data !== undefined || !skills.error) && (
        <div className="grid grid-cols-[300px_minmax(0,1fr)] items-start gap-20 max-lg:grid-cols-1">
          <Pane pad={10} gap={6}>
            <SearchInput
              label={t("field.search")}
              className="w-full"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Select<VerdictFilter>
              aria-label={t("field.verdict_filter")}
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: t("field.verdict_all") },
                ...SCAN_VERDICTS.map((verdict) => ({
                  value: verdict,
                  label: tGlobal(`verdict.${verdict}`),
                })),
              ]}
            />
            {skills.data === undefined &&
              [0, 1, 2, 3].map((index) => <Skeleton key={index} height={58} />)}
            {visible.map((skill) => (
              <SkillRow
                key={skill.id}
                skill={skill}
                verdict={toVerdict(verdictOf(skill)?.severity)}
                acknowledged={Boolean(verdictOf(skill)?.acknowledgedAt)}
                selected={skill.id === selected?.id}
                onSelect={() => setSelectedId(skill.id)}
              />
            ))}
            {skills.data !== undefined && visible.length === 0 && (
              <Hint className="px-12 py-10">{t("empty.no_match")}</Hint>
            )}
          </Pane>

          {selected ? (
            <SkillDetail
              key={selected.id}
              skill={selected}
              fork={rows.find((skill) => skill.forkedFrom === selected.id)}
              origin={rows.find((skill) => skill.id === selected.forkedFrom)}
              onSelect={setSelectedId}
              onChanged={skills.reload}
              onDeleted={async () => {
                setSelectedId(null);
                await skills.reload();
              }}
              onVerdict={(verdict) =>
                setDetails((current) => ({
                  ...current,
                  [selected.id]: verdict,
                }))
              }
              acknowledgement={acknowledgements[selected.id]}
              onAcknowledged={(acknowledgement) =>
                setAcknowledgements((current) => ({
                  ...current,
                  [selected.id]: acknowledgement,
                }))
              }
            />
          ) : (
            <EmptyState
              message={t("empty.nothing_selected")}
              hint={t("empty.nothing_selected_hint")}
            />
          )}
        </div>
      )}

      {creating && (
        <SkillCreateModal
          takenSlugs={rows.map((skill) => skill.slug)}
          onClose={() => setCreating(false)}
          onCreated={async (skillId) => {
            await skills.reload();
            setSelectedId(skillId);
            setCreating(false);
          }}
        />
      )}
      {importing && (
        <SkillImportModal
          onClose={() => setImporting(false)}
          onImported={async (skillId) => {
            await skills.reload();
            if (skillId) setSelectedId(skillId);
          }}
        />
      )}
    </Page>
  );
}

/** The library and the lifecycle overview share the route; `?view=` picks one. */
export function SkillsScreen() {
  const view = useSearchParams().get("view");
  return view === "lifecycle" ? <SkillLifecycle /> : <SkillLibrary />;
}
