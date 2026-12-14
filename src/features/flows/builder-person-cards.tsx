"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Hint,
  InlineNotice,
  Row,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import type { ConductorPersonCandidate } from "@/lib/core/api";

import {
  type BuilderPersonCandidate,
  type BuilderPersonSuggestion,
  candidateKey,
  type PersonQuestion,
} from "./builder-people";
import { PersonPicker } from "./person-picker";

/** One directory hit as a button; a `similar` hit says so. */
export function CandidateButton({
  candidate,
  disabled,
  markSimilar = true,
  onPick,
}: {
  candidate: BuilderPersonCandidate;
  disabled: boolean;
  /** Off inside a question, which already asks "did you mean". */
  markSimilar?: boolean;
  onPick: (candidate: BuilderPersonCandidate) => void;
}) {
  const t = useTranslations("workflows");
  return (
    <Button size={32} disabled={disabled} onClick={() => onPick(candidate)}>
      {[
        candidate.displayName,
        candidate.hint ?? candidate.email,
        candidate.channelType,
        markSimilar && candidate.similar ? t("chat.person_similar") : null,
      ]
        .filter(Boolean)
        .join(" · ")}
    </Button>
  );
}

/** Candidates of one lookup, or why there are none. */
export function CandidateList({
  candidates,
  partial,
  disabled,
  noneText,
  onPick,
}: {
  candidates: readonly BuilderPersonCandidate[];
  partial: boolean;
  disabled: boolean;
  noneText: string;
  onPick: (candidate: BuilderPersonCandidate) => void;
}) {
  const t = useTranslations("workflows");
  return (
    <>
      {candidates.length === 0 ? (
        <Hint>{noneText}</Hint>
      ) : (
        <Row gap={6}>
          {candidates.map((candidate) => (
            <CandidateButton
              key={candidateKey(candidate)}
              candidate={candidate}
              disabled={disabled}
              onPick={onPick}
            />
          ))}
        </Row>
      )}
      {partial && <Hint>{t("chat.person_partial")}</Hint>}
    </>
  );
}

/** "Übernommen: …" with the way back. */
export function AppliedPerson({
  name,
  onReset,
}: {
  name: string;
  onReset: () => void;
}) {
  const t = useTranslations("workflows");
  return (
    <Row gap={8}>
      <Status tone="ok">{t("chat.person_applied", { name })}</Status>
      <TextLink onClick={onReset}>{t("chat.reset")}</TextLink>
    </Row>
  );
}

/** A person named in a human step of the draft. */
export function PersonCard({
  suggestion,
  pickedName,
  questioned,
  frozen,
  onPick,
  onReset,
}: {
  suggestion: BuilderPersonSuggestion;
  pickedName?: string;
  /** A question above already asks about this name. */
  questioned: boolean;
  frozen: boolean;
  onPick: (candidate: BuilderPersonCandidate) => void;
  onReset: () => void;
}) {
  const t = useTranslations("workflows");
  const { query, stepId, candidates, partial } = suggestion;
  if (pickedName) return <AppliedPerson name={pickedName} onReset={onReset} />;
  return (
    <Stack gap={6}>
      <Hint>{t("chat.person_query", { query, step: stepId })}</Hint>
      {questioned ? (
        <Hint>{t("chat.person_see_question")}</Hint>
      ) : (
        <CandidateList
          candidates={candidates}
          partial={partial}
          disabled={frozen}
          noneText={t("chat.person_none")}
          onPick={onPick}
        />
      )}
    </Stack>
  );
}

/**
 * The kernel's "Meinst du …?" for one name, with the close names as choices
 * or, when the directory knows nobody like it, a search. Whatever the
 * admin picks applies to every step and template slot with that name;
 * nothing is chosen for them.
 */
export function PersonQuestionCard({
  question,
  offered,
  answerable,
  appliedNames,
  frozen,
  onApply,
  onReset,
}: {
  question: PersonQuestion;
  /** The people the question offers, once each (`questionChoices`). */
  offered: readonly BuilderPersonCandidate[];
  /** `false` when no step or slot of this turn carries the name. */
  answerable: boolean;
  /** Names already applied to every target of this question. */
  appliedNames: string[];
  frozen: boolean;
  onApply: (candidate: ConductorPersonCandidate) => void;
  onReset: () => void;
}) {
  const t = useTranslations("workflows");
  const [search, setSearch] = useState("");
  if (appliedNames.length > 0) {
    return <AppliedPerson name={appliedNames.join(", ")} onReset={onReset} />;
  }
  if (!answerable) {
    // Nothing in this draft carries the name, so a pick would go nowhere.
    return (
      <InlineNotice tone="warn" icon="help" title={question.text}>
        {t("chat.question_no_target")}
      </InlineNotice>
    );
  }
  return (
    <InlineNotice tone="warn" icon="help" title={question.text}>
      <Stack gap={8}>
        {offered.length > 0 && (
          <Row gap={6}>
            {offered.map((candidate) => (
              <CandidateButton
                key={candidateKey(candidate)}
                candidate={candidate}
                markSimilar={false}
                disabled={frozen}
                onPick={onApply}
              />
            ))}
          </Row>
        )}
        <Hint>
          {offered.length > 0
            ? t("chat.question_other")
            : t("chat.question_search")}
        </Hint>
        <PersonPicker
          label={t("chat.question_search_label", { query: question.query })}
          value={search}
          onChange={(value, candidate) => {
            setSearch(value);
            if (candidate) onApply(candidate);
          }}
        />
      </Stack>
    </InlineNotice>
  );
}
