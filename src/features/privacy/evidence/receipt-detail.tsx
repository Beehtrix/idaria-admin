"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import {
  Code,
  Hint,
  KeyValueRow,
  Pane,
  Row,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import type { TurnReceiptDto } from "@/lib/core/receipts";

import {
  explainerKeys,
  outcomeText,
  severityOf,
  shortTurnId,
  spansText,
} from "./receipt-text";
import { ReportForm } from "./report-form";

function Listed({ lines }: { lines: ReactNode[] }) {
  return <span className="inline-flex flex-col items-end gap-2">{lines}</span>;
}

function MaskingFacts({ item }: { item: TurnReceiptDto }) {
  const t = useTranslations("privacy_evidence");
  const r = item.receipt;
  const prompt = r.maskedPromptSpans ?? [];
  const context = r.maskedContextSpans ?? [];
  const factCheck = r.verifierEgress;
  return (
    <div className="flex min-w-0 flex-col gap-0">
      <KeyValueRow label={t("detail.interned")}>
        {r.datasetsInterned}
      </KeyValueRow>
      <KeyValueRow label={t("detail.fields")}>
        {t("detail.fields_value", {
          masked: r.fieldsMasked,
          clear: r.fieldsCleartext,
        })}
      </KeyValueRow>
      {r.verbsExecuted.length > 0 && (
        <KeyValueRow label={t("detail.verbs")}>
          <Code size={12} color="text">
            {r.verbsExecuted.join(", ")}
          </Code>
        </KeyValueRow>
      )}
      {r.pseudonymProjectionUsed && (
        <KeyValueRow label={t("detail.pseudonym")}>
          {t("detail.pseudonym_yes")}
        </KeyValueRow>
      )}
      <KeyValueRow label={t("detail.prompt")}>
        {prompt.length > 0 ? spansText(prompt, t) : t("detail.zero")}
      </KeyValueRow>
      <KeyValueRow label={t("detail.context")}>
        {context.length > 0 ? spansText(context, t) : t("detail.zero")}
      </KeyValueRow>
      <KeyValueRow label={t("detail.fact_check")}>
        {factCheck && factCheck.requests > 0
          ? t("detail.fact_check_value", {
              requests: factCheck.requests,
              spots: factCheck.maskedSpans.length,
            })
          : t("detail.zero")}
      </KeyValueRow>
    </div>
  );
}

function ExceptionFacts({ item }: { item: TurnReceiptDto }) {
  const t = useTranslations("privacy_evidence");
  const format = useFormatter();
  const kb = (bytes: number) =>
    t("detail.kb", {
      value: format.number(bytes / 1024, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    });
  const r = item.receipt;
  const bypassed = r.bypassedTools ?? [];
  const cleared = r.operatorClearedFields ?? [];
  const structured = r.structuredPayloads ?? [];
  const errors = r.toolErrors ?? [];
  const detector = r.nameDetector;
  return (
    <div className="flex min-w-0 flex-col gap-0">
      <KeyValueRow label={t("detail.bypassed")}>
        {bypassed.length === 0 && r.unprotected !== true && t("detail.none")}
        {bypassed.length === 0 && r.unprotected === true && (
          <Status tone="warn">{t("detail.unprotected_flag")}</Status>
        )}
        {bypassed.length > 0 && (
          <Listed
            lines={bypassed.map((entry) => (
              <span key={`${entry.pluginId}-${entry.toolName}`}>
                <span className="font-mono text-13 text-status-warning">
                  {entry.toolName}
                </span>{" "}
                · {entry.pluginId} · {kb(entry.bytes)}
              </span>
            ))}
          />
        )}
      </KeyValueRow>
      <KeyValueRow label={t("detail.cleared")}>
        {cleared.length > 0 ? (
          <Listed
            lines={cleared.map((entry) => (
              <Code
                key={`${entry.toolName}-${entry.field}`}
                size={12}
                color="text"
              >
                {entry.toolName}: {entry.field}
              </Code>
            ))}
          />
        ) : (
          t("detail.none")
        )}
      </KeyValueRow>
      <KeyValueRow label={t("detail.named")}>
        {r.identityValuesOnWire ?? 0}
      </KeyValueRow>
      <KeyValueRow label={t("detail.structured")}>
        {structured.length > 0 ? (
          <Listed
            lines={structured.map((entry) => (
              <span key={`${entry.serverName}-${entry.toolName}`}>
                <Code size={12} color="text">
                  {entry.toolName}
                </Code>{" "}
                · {entry.serverName} · {kb(entry.bytes)} ·{" "}
                {entry.hasOutputSchema
                  ? t("detail.schema_yes")
                  : t("detail.schema_no")}
              </span>
            ))}
          />
        ) : (
          t("detail.none")
        )}
      </KeyValueRow>
      {errors.length > 0 && (
        <KeyValueRow label={t("detail.tool_errors")}>
          <Listed
            lines={errors.map((entry, index) => (
              <span key={`${entry.toolName}-${index}`}>
                <Code size={12} color="text">
                  {entry.toolName}
                </Code>{" "}
                ·{" "}
                {t.has(`carrier.${entry.carrier}`)
                  ? t(`carrier.${entry.carrier}`)
                  : entry.carrier}{" "}
                · {outcomeText(entry, t)} · {kb(entry.bytes)}
              </span>
            ))}
          />
        </KeyValueRow>
      )}
      <KeyValueRow label={t("detail.name_detector")}>
        {detector === undefined && t("detector.not_run")}
        {detector === "active" && (
          <Status tone="ok">{t("detector.active")}</Status>
        )}
        {detector === "unconfigured" && t("detector.unconfigured")}
        {detector === "failed" && (
          <Status tone="warn">{t("detector.failed")}</Status>
        )}
      </KeyValueRow>
    </div>
  );
}

export function ReceiptDetail({ item }: { item: TurnReceiptDto }) {
  const t = useTranslations("privacy_evidence");
  const format = useFormatter();
  const [reporting, setReporting] = useState(false);
  const severity = severityOf(item.receipt);
  const meta = [
    format.dateTime(new Date(item.createdAt), {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }),
    item.channel,
    item.sessionScope && t("detail.meta_scope", { scope: item.sessionScope }),
    item.provider && t("detail.meta_provider", { provider: item.provider }),
    item.fallbackUsed && t("table.fallback"),
  ].filter(Boolean);

  return (
    <Pane
      pad={16}
      gap={12}
      title={
        <span title={item.turnId}>
          <Code>{shortTurnId(item.turnId)}</Code>
        </span>
      }
      description={meta.join(" · ")}
    >
      <Row>
        <Status tone={severity.tone} size={15}>
          {t(`severity.${severity.key}`)}
        </Status>
        <Hint>{t(`summary.${severity.key}`)}</Hint>
      </Row>
      <div className="grid grid-cols-1 items-start gap-28 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <MaskingFacts item={item} />
        <ExceptionFacts item={item} />
      </div>
      <Stack gap={4}>
        {explainerKeys(item.receipt).map((key) => (
          <Hint key={key}>{t(`explainer.${key}`)}</Hint>
        ))}
      </Stack>
      <Row gap={20}>
        <TextLink icon="flag" onClick={() => setReporting((value) => !value)}>
          {t("button.report_miss")}
        </TextLink>
      </Row>
      {reporting && <ReportForm turnId={item.turnId} />}
    </Pane>
  );
}
