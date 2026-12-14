"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import {
  Button,
  Divider,
  Hint,
  Pane,
  Radio,
  RadioGroup,
  Row,
  ScanVerdict,
  Skeleton,
  Stack,
  type StepItem,
  TextLink,
  VerticalSteps,
} from "@/components/ui";
import type { SkillImportResult } from "@/lib/core/agent-builder";
import type { AdminProvider } from "@/lib/core/api";
import { BUSINESS_CASES, type BusinessCase } from "@/lib/core/business-cases";
import { isAdminInstalled } from "@/lib/core/plugin-counts";

import { useBusinessCase } from "./onboarding-store";
import { isRecommendationInstalled, Recommendations } from "./recommendations";
import { SkillImportModal } from "./skill-import-modal";
import type { DashboardData } from "./use-dashboard-data";

function assignedProvider(data: DashboardData): AdminProvider | undefined {
  const source = data.providers.data;
  if (!source) return undefined;
  const assignment =
    source.assignments.find((a) => a.installed) ?? source.assignments[0];
  return source.providers.find((p) => p.id === assignment?.provider);
}

function useLlmStep(data: DashboardData): {
  done: boolean;
  meta?: ReactNode;
  body?: ReactNode;
} {
  const t = useTranslations("dashboard");
  const runtime = data.runtime;

  if (runtime === undefined)
    return { done: false, meta: <Skeleton width={120} /> };

  if (runtime === "up") {
    const provider = assignedProvider(data);
    if (provider?.toolLess || provider?.id === "claude-cli") {
      return { done: true, meta: t("setup.llm_via_cli") };
    }
    if (provider?.oauthConnect) {
      return { done: true, meta: t("setup.llm_via_oauth") };
    }
    if (provider?.status === "verified") {
      return {
        done: true,
        meta: t("setup.llm_via_key", { name: provider.label }),
      };
    }
    return {
      done: true,
      meta: provider
        ? t("setup.llm_via_provider", { name: provider.label })
        : t("setup.llm_running"),
    };
  }

  if (runtime === "unreachable") {
    return {
      done: false,
      meta: t("setup.llm_unknown"),
      body: (
        <TextLink href="/system/update" icon="arrow-right">
          {t("setup.open_update")}
        </TextLink>
      ),
    };
  }

  if (runtime === "database_unavailable") {
    return {
      done: false,
      meta: t("setup.llm_database"),
      body: (
        <TextLink href="/system/platform" icon="arrow-right">
          {t("setup.open_system")}
        </TextLink>
      ),
    };
  }

  const verified = data.providers.data?.providers.some(
    (p) => p.status === "verified",
  );
  const loggedIn = data.cli.data?.backends.some((b) => b.loggedIn === "yes");
  if (verified || loggedIn) {
    return {
      done: false,
      meta: t("setup.llm_unassigned"),
      body: (
        <TextLink href="/system/llm" icon="arrow-right">
          {t("setup.assign_runtime")}
        </TextLink>
      ),
    };
  }

  return {
    done: false,
    meta: t("setup.llm_missing"),
    body: (
      <Row gap={8}>
        <Button size={32} variant="primary" href="/system/llm">
          {t("setup.connect_key")}
        </Button>
        <Button size={32} href="/system/llm?tab=subscriptions">
          {t("setup.connect_subscription")}
        </Button>
      </Row>
    ),
  };
}

function CasePicker({ onSelect }: { onSelect: (id: string) => void }) {
  const t = useTranslations("dashboard");
  return (
    <RadioGroup label={t("setup.case_question")} onChange={onSelect} value="">
      {BUSINESS_CASES.map((item) => (
        <Radio
          key={item.id}
          value={item.id}
          label={t(`case.${item.id}_name`)}
          description={t(`case.${item.id}_description`)}
        />
      ))}
    </RadioGroup>
  );
}

function SkillImportResultRow({
  result,
  onAgain,
}: {
  result: SkillImportResult;
  onAgain: () => void;
}) {
  const t = useTranslations("dashboard");
  return (
    <Stack gap={6}>
      <Row gap={10}>
        <span className="text-13 text-ink">
          {t("skill.imported", { name: result.skill.name })}
        </span>
        {result.verdict && <ScanVerdict verdict={result.verdict.severity} />}
      </Row>
      <Row gap={14}>
        <TextLink href="/capabilities/skills" icon="arrow-right">
          {t("skill.to_list")}
        </TextLink>
        <TextLink href="/capabilities/builder" icon="arrow-right">
          {t("skill.to_builder")}
        </TextLink>
        <TextLink onClick={onAgain} icon="upload">
          {t("skill.import_another")}
        </TextLink>
      </Row>
    </Stack>
  );
}

export function Onboarding({
  data,
  onHide,
}: {
  data: DashboardData;
  onHide: () => void;
}) {
  const t = useTranslations("dashboard");
  const [caseId, setCaseId] = useBusinessCase();
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<SkillImportResult | null>(null);

  const selected: BusinessCase | undefined = BUSINESS_CASES.find(
    (item) => item.id === caseId,
  );
  const llm = useLlmStep(data);
  const catalog = data.plugins.data?.items;
  const adminCount = (catalog ?? []).filter(isAdminInstalled).length;
  const installStepDone = adminCount > 0;

  const recommended = selected
    ? selected.plugins.filter((item) =>
        isRecommendationInstalled(item.id, catalog ?? []),
      ).length
    : 0;

  const done = [llm.done, selected !== undefined, installStepDone];
  const current = done.indexOf(false);
  const stateOf = (index: number): StepItem["state"] =>
    done[index] ? "done" : index === current ? "current" : "pending";

  const steps: StepItem[] = [
    { label: t("setup.step_llm"), meta: llm.meta, state: stateOf(0) },
    {
      label: t("setup.step_case"),
      state: stateOf(1),
      meta: selected ? (
        <>
          {t(`case.${selected.id}_name`)} ·{" "}
          <button
            type="button"
            onClick={() => setCaseId(null)}
            className="cursor-pointer border-0 bg-transparent p-0 text-12 text-meta underline"
          >
            {t("setup.change")}
          </button>
        </>
      ) : (
        t("setup.case_open")
      ),
    },
    {
      label: t("setup.step_plugins"),
      state: stateOf(2),
      meta: data.plugins.loading ? (
        <Skeleton width={100} />
      ) : !catalog ? (
        t("status.not_loadable")
      ) : selected ? (
        t("setup.recommended_count", {
          installed: recommended,
          total: selected.plugins.length,
        })
      ) : installStepDone ? (
        t("setup.installed_count", { count: adminCount })
      ) : (
        t("setup.pick_case_first")
      ),
    },
  ];

  const embeddingsOff = data.embeddings.data?.capabilityPublished === false;

  return (
    <Pane
      title={t("title.setup")}
      description={t("setup.progress", {
        done: done.filter(Boolean).length,
        total: done.length,
      })}
      actions={
        <Button variant="ghost" size={32} onClick={onHide}>
          {t("button.hide")}
        </Button>
      }
    >
      <Stack>
        <VerticalSteps steps={steps} />
        {llm.body}
        <Divider />
        {selected ? (
          <Recommendations
            businessCase={selected}
            plugins={catalog ?? []}
            catalogFailed={
              data.plugins.data === undefined && !data.plugins.loading
            }
            loading={data.plugins.loading}
          />
        ) : (
          <CasePicker onSelect={setCaseId} />
        )}
        {embeddingsOff && (
          <Stack gap={4}>
            <Hint>{t("setup.embeddings_note")}</Hint>
            <TextLink
              href="/system/embeddings"
              icon="arrow-right"
              className="self-start"
            >
              {t("setup.embeddings_action")}
            </TextLink>
          </Stack>
        )}
        {imported ? (
          <SkillImportResultRow
            result={imported}
            onAgain={() => setImporting(true)}
          />
        ) : null}
        <Row gap={20}>
          {!imported && (
            <TextLink icon="upload" onClick={() => setImporting(true)}>
              {t("setup.bring_skills")}
            </TextLink>
          )}
          <TextLink href="/capabilities/plugins" icon="arrow-right">
            {t("setup.open_store")}
          </TextLink>
        </Row>
      </Stack>
      {importing && (
        <SkillImportModal
          onClose={() => setImporting(false)}
          onImported={(result) => {
            setImporting(false);
            setImported(result);
          }}
        />
      )}
    </Pane>
  );
}
