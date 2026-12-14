"use client";

import { useTranslations } from "next-intl";

import { Code, InlineNotice, TextLink } from "@/components/ui";

import type { TurnError } from "./chat-model";

const CAUSE_KEYS: Readonly<Record<string, string>> = {
  contradicted: "contradicted",
  tool_not_called: "tool_not_called",
  citation_missing: "citation_missing",
  insufficient_evidence: "insufficient_evidence",
  check_failed: "check_failed",
  not_checked: "not_checked",
};

/**
 * The tools named here really ran, the question is still open. Both halves
 * stay on screen so nobody repeats a side effect blindly.
 */
export function TurnIncomplete({
  tools,
  supportId,
  hasAnswerText,
}: {
  tools: readonly string[];
  supportId?: string;
  hasAnswerText: boolean;
}) {
  const t = useTranslations("workbench");
  return (
    <InlineNotice tone="warn" title={t("incomplete.title")}>
      {!hasAnswerText && (
        <span className="flex flex-col gap-4">
          <span>
            {t(
              tools.length > 0 ? "incomplete.body" : "incomplete.body_no_tools",
            )}
          </span>
          {tools.length > 0 && (
            <span>
              {t("incomplete.tools")} <Code size={12}>{tools.join(", ")}</Code>
            </span>
          )}
          {supportId && (
            <span className="text-13 text-meta">
              {t("error.support_ref", { id: supportId })}
            </span>
          )}
        </span>
      )}
    </InlineNotice>
  );
}

export function FactCheckBlocked({
  hasAnswerText,
  cause,
  contradictionCount,
}: {
  hasAnswerText: boolean;
  cause?: string;
  contradictionCount?: number;
}) {
  const t = useTranslations("workbench");
  const key = cause ? CAUSE_KEYS[cause] : undefined;
  const count = Math.max(contradictionCount ?? 1, 1);
  return (
    <InlineNotice tone="warn" title={t("blocked.title")}>
      {!hasAnswerText &&
        (key ? t(`blocked.cause.${key}`, { count }) : t("blocked.body"))}
    </InlineNotice>
  );
}

function errorLead(text: string, supportId: string | undefined): string {
  if (!supportId) return text;
  return text.split("\n\n").slice(0, -1).join("\n\n") || text;
}

/** A failed turn: what happened, the jump to the fix, the support id. */
export function TurnFailed({
  error,
  text,
}: {
  error: TurnError | undefined;
  text: string;
}) {
  const t = useTranslations("workbench");
  if (error?.kind === "aborted") {
    return <span className="text-13 text-meta">{error.text}</span>;
  }
  return (
    <InlineNotice
      tone="down"
      title={t("error.title")}
      actions={
        error?.kind === "auth" || error?.kind === "model" ? (
          <TextLink href="/system/llm" icon="arrow-right">
            {t("error.open_llm")}
          </TextLink>
        ) : undefined
      }
    >
      <span className="whitespace-pre-wrap">
        {errorLead(error?.text ?? text, error?.supportId)}
      </span>
      {error?.supportId && (
        <span className="mt-4 block text-13 text-meta">
          {t("error.support_ref_label")}{" "}
          <Code size={12} color="meta">
            {error.supportId}
          </Code>
        </span>
      )}
    </InlineNotice>
  );
}
