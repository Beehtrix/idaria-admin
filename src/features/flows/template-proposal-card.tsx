"use client";

import { useTranslations } from "next-intl";

import { Button, Hint, Stack } from "@/components/ui";
import {
  type ConductorTemplate,
  type ConductorTemplateSlotMapping,
  resolveConductorText,
} from "@/lib/core/api";

import {
  type BuilderPersonCandidate,
  type BuilderTemplateProposal,
  currentSlotPick,
  hasQuestion,
  type PersonQuestion,
  prefillWithPeople,
  type SlotPick,
  type TemplatePersonSuggestion,
} from "./builder-people";
import { AppliedPerson, CandidateList } from "./builder-person-cards";

const REF_KINDS = [
  "agents",
  "actions",
  "groups",
  "people",
  "events",
  "channels",
] as const;

export function slotCoverage(
  template: ConductorTemplate,
  prefill: ConductorTemplateSlotMapping,
): { filled: number; total: number } {
  let filled = 0;
  let total = 0;
  for (const kind of REF_KINDS) {
    for (const slot of template.slots[kind] ?? []) {
      total += 1;
      if (prefill[kind]?.[slot.key]?.trim()) filled += 1;
    }
  }
  for (const slot of template.slots.text ?? []) {
    total += 1;
    if (prefill.text?.[slot.key]?.trim()) filled += 1;
  }
  return { filled, total };
}

/**
 * A template the builder suggests, with a row per people slot it found a
 * name for. The slot stays empty until the administrator picks a person (ADR
 * 0252); "Vorlage verwenden" carries the picks into the form.
 */
export function TemplateProposalCard({
  proposal,
  template,
  locale,
  suggestions,
  questions,
  picks,
  frozen,
  onPick,
  onReset,
  onApply,
}: {
  proposal: BuilderTemplateProposal;
  template: ConductorTemplate;
  locale: string;
  /** Lookups of this proposal's people slots. */
  suggestions: readonly TemplatePersonSuggestion[];
  questions: readonly PersonQuestion[];
  picks: Readonly<Record<string, SlotPick>>;
  frozen: boolean;
  onPick: (slotKey: string, candidate: BuilderPersonCandidate) => void;
  onReset: (slotKey: string) => void;
  onApply: (prefill: ConductorTemplateSlotMapping) => void;
}) {
  const t = useTranslations("workflows");
  const prefill = prefillWithPeople(proposal, picks);
  const coverage = slotCoverage(template, prefill);
  const slotLabel = (slotKey: string) => {
    const slot = (template.slots.people ?? []).find(
      (entry) => entry.key === slotKey,
    );
    return slot ? resolveConductorText(slot.label, locale) : slotKey;
  };

  return (
    <Stack gap={6}>
      <span className="text-14 font-medium text-ink">
        {resolveConductorText(template.name, locale)} ·{" "}
        {t("template.version", { version: proposal.version })}
      </span>
      <Hint>{proposal.reason}</Hint>
      {Object.entries(proposal.personNames ?? {}).map(([slotKey, name]) => {
        const picked = currentSlotPick(proposal, slotKey, picks)?.candidate;
        const lookup = suggestions.find((entry) => entry.slotKey === slotKey);
        return (
          <Stack key={slotKey} gap={6}>
            <Hint>
              {t("chat.slot_person", { slot: slotLabel(slotKey), name })}
            </Hint>
            {picked ? (
              <AppliedPerson
                name={picked.displayName}
                onReset={() => onReset(slotKey)}
              />
            ) : hasQuestion(name, questions) ? (
              <Hint>{t("chat.person_see_question")}</Hint>
            ) : lookup ? (
              <CandidateList
                candidates={lookup.candidates}
                partial={lookup.partial}
                disabled={frozen}
                noneText={t("chat.slot_person_none")}
                onPick={(candidate) => onPick(slotKey, candidate)}
              />
            ) : (
              <Hint>{t("chat.slot_person_none")}</Hint>
            )}
          </Stack>
        );
      })}
      <Hint>{t("chat.coverage", coverage)}</Hint>
      <div>
        <Button size={32} disabled={frozen} onClick={() => onApply(prefill)}>
          {t("chat.use_template")}
        </Button>
      </div>
    </Stack>
  );
}
