"use client";

import { useTranslations } from "next-intl";

import { Field, InlineNotice, Pane, Select } from "@/components/ui";
import { LOCALES } from "@/i18n/locales";
import type { ModeratorContractIssue } from "@/lib/core/moderators";

import { useModeratorIssueText } from "./moderator-readiness";

/** Issue paths of a 422 `moderator_contract_violation` that are not axes. */
export const ISSUE_INSTRUCTIONS = "instructions";
export const ISSUE_NOTES = "personality.custom_notes";
export const ISSUE_SYCOPHANCY = "quality.sycophancy";

const INHERIT_LANGUAGE = "__inherit";

/** Which identity section holds the field an issue path points at. */
function issueSection(path: string): "boundaries" | "character" {
  return path === ISSUE_SYCOPHANCY ? "boundaries" : "character";
}

/** The moderator's moderation language; `""` = the installation language. */
export function ModeratorLanguagePane({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (next: string) => void;
}) {
  const t = useTranslations("agent_detail");
  return (
    <Pane pad={20} gap={16}>
      <Field
        label={t("moderator.identity.language")}
        hint={t("moderator.identity.language_hint")}
      >
        <Select
          className="w-300"
          disabled={disabled}
          value={value || INHERIT_LANGUAGE}
          options={[
            {
              value: INHERIT_LANGUAGE,
              label: t("moderator.identity.language_inherit"),
            },
            ...LOCALES.map((locale) => ({
              value: locale,
              label: t(`moderator.identity.language_option.${locale}`),
            })),
            // A tag set through the API that this UI has no name for stays
            // selectable, so a save does not silently replace it.
            ...(value && !(LOCALES as readonly string[]).includes(value)
              ? [{ value, label: value, mono: true }]
              : []),
          ]}
          onChange={(next) => onChange(next === INHERIT_LANGUAGE ? "" : next)}
        />
      </Field>
    </Pane>
  );
}

/** The findings of a refused save, each with the section it is about. */
export function ContractIssuesNotice({
  title,
  issues,
}: {
  title: string;
  issues: readonly ModeratorContractIssue[];
}) {
  const t = useTranslations("agents");
  const tDetail = useTranslations("agent_detail");
  const issueText = useModeratorIssueText();
  return (
    <InlineNotice tone="down" title={title}>
      <ul className="m-0 flex list-disc flex-col gap-4 pl-18">
        {issues.map((issue, index) => (
          <li key={`${issue.path}:${issue.rule}:${String(index)}`}>
            {tDetail("moderator.issue_on_section", {
              section: t(`section.${issueSection(issue.path)}`),
              issue: issueText(issue),
            })}
          </li>
        ))}
      </ul>
    </InlineNotice>
  );
}
