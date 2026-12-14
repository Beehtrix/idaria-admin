"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import { Status, type StatusTone, TextLink } from "@/components/ui";
import { evidenceHref } from "@/features/privacy/paths";
import { factCheckBadgeView } from "@/lib/core/fact-check-badge";

import type { ChatMessage } from "./chat-model";
import { receiptSeverity } from "./chat-model";
import { AutoPromoted, SaveMemory } from "./memory-actions";
import { MissReport, ReceiptSummary } from "./privacy-receipt";

const FACT_CHECK_TONE: Record<string, StatusTone> = {
  success: "ok",
  warning: "warn",
  info: "neutral",
  danger: "down",
  neutral: "rest",
};

function FactCheckStatus({ message }: { message: ChatMessage }) {
  const t = useTranslations("workbench");
  const view = factCheckBadgeView(message.factCheck, {
    systemData: message.systemData === true,
  });
  if (!view) return null;
  return (
    <span title={t(`fact_check.hint.${view.hint}`, { count: view.count })}>
      <Status tone={FACT_CHECK_TONE[view.tone] ?? "rest"}>
        {t(`fact_check.label.${view.state}`, { count: view.count })}
      </Status>
    </span>
  );
}

function useTelemetry(message: ChatMessage): string | null {
  const t = useTranslations("workbench");
  const format = useFormatter();
  const parts: string[] = [];
  if (message.telemetry) {
    parts.push(t("footer.tools", { count: message.telemetry.tool_calls }));
    parts.push(t("footer.iterations", { count: message.telemetry.iterations }));
  }
  if (message.model) parts.push(message.model);
  if (
    message.finishedAt !== undefined &&
    !message.proactive &&
    !message.error
  ) {
    const seconds = (message.finishedAt - message.startedAt) / 1000;
    parts.push(
      t("footer.seconds", {
        seconds: format.number(seconds, {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        }),
      }),
    );
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Verdicts on the left, what can be done with this turn on the right. */
export function MessageFooter({
  message,
  onDiscardAutoPromoted,
}: {
  message: ChatMessage;
  onDiscardAutoPromoted: (messageId: string) => void;
}) {
  const t = useTranslations("workbench");
  const telemetry = useTelemetry(message);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const { privacyReceipt: receipt, receiptId, turnId } = message;
  const canKeep =
    !message.streaming &&
    !message.error &&
    !message.factCheckBlocked &&
    turnId !== undefined;
  const hasVerdicts =
    Boolean(telemetry) || Boolean(receipt) || Boolean(message.factCheck);
  if (!hasVerdicts && !canKeep) return null;
  const masked = receipt?.fieldsMasked ?? message.maskedValues?.length ?? 0;
  const severity = receipt ? receiptSeverity(receipt) : "ok";
  return (
    <>
      <div className="flex flex-wrap items-center gap-16 border-t border-t-line pt-10">
        <FactCheckStatus message={message} />
        {masked > 0 && (
          <Status tone={severity === "down" ? "down" : "warn"}>
            {t("footer.masked", { count: masked })}
          </Status>
        )}
        {message.systemData && (
          <span title={t("footer.system_data_hint")}>
            <Status tone="neutral">{t("footer.system_data")}</Status>
          </span>
        )}
        {telemetry && (
          <span className="text-13 leading-[1.45] text-meta tabular-nums">
            {telemetry}
          </span>
        )}
        <span className="flex-1" />
        {receipt && (
          <TextLink onClick={() => setReceiptOpen(!receiptOpen)}>
            {t("footer.evidence")}
          </TextLink>
        )}
        {!receipt && receiptId && (
          <TextLink href={evidenceHref(receiptId)}>
            {t("footer.evidence")}
          </TextLink>
        )}
        {receipt && (
          <TextLink onClick={() => setReportOpen(true)}>
            {t("footer.report")}
          </TextLink>
        )}
        {canKeep &&
          (message.autoPromotedMkId ? (
            <AutoPromoted
              memoryId={message.autoPromotedMkId}
              kind={message.palaiaExcerpt?.suggestedKind ?? "insight"}
              onDiscarded={() => onDiscardAutoPromoted(message.id)}
            />
          ) : (
            <SaveMemory
              turnId={turnId}
              content={message.content}
              excerpt={message.palaiaExcerpt}
            />
          ))}
      </div>
      {receiptOpen && receipt && (
        <ReceiptSummary receipt={receipt} receiptId={receiptId} />
      )}
      {reportOpen && (
        <MissReport turnId={receiptId} onClose={() => setReportOpen(false)} />
      )}
    </>
  );
}
