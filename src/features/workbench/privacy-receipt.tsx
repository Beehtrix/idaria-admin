"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Fact,
  FactGrid,
  Field,
  Hint,
  Modal,
  Pane,
  Stack,
  TextInput,
  TextLink,
} from "@/components/ui";
import { evidenceHref } from "@/features/privacy/paths";
import type { PrivacyReceipt, ToolErrorEntry } from "@/lib/core/chat-sessions";
import { createMissReport } from "@/lib/core/privacy-reports";

import {
  formatMaskedSpans,
  receiptExplainerKeys,
  receiptSeverity,
  SUMMARY_MAX_LENGTH,
  TERM_MAX_LENGTH,
} from "./chat-model";

function useToolErrorText() {
  const t = useTranslations("workbench");
  return (entry: ToolErrorEntry) => {
    if (entry.outcome === "withheld") return t("receipt.tool_error_withheld");
    if (entry.outcome === "passed") return t("receipt.tool_error_passed");
    const spans = entry.redactedSpans ?? [];
    return spans.length > 0
      ? t("receipt.tool_error_redacted", { spans: formatMaskedSpans(spans) })
      : t("receipt.tool_error_checked");
  };
}

function Lines({ title, lines }: { title: string; lines: React.ReactNode[] }) {
  if (lines.length === 0) return null;
  return (
    <Stack gap={4}>
      <span className="text-12 text-meta">{title}</span>
      {lines.map((line, index) => (
        <span key={index} className="text-13 text-text">
          {line}
        </span>
      ))}
    </Stack>
  );
}

/** Short form of the receipt in the chat. PII-free by construction. */
export function ReceiptSummary({
  receipt,
  receiptId,
}: {
  receipt: PrivacyReceipt;
  receiptId?: string;
}) {
  const t = useTranslations("workbench");
  const toolErrorText = useToolErrorText();
  const severity = receiptSeverity(receipt);
  const prompt = receipt.maskedPromptSpans ?? [];
  const context = receipt.maskedContextSpans ?? [];
  const factCheck = receipt.verifierEgress;
  const admin = receipt.operatorClearedFields ?? [];
  return (
    <Pane
      pad={16}
      gap={12}
      tone={severity}
      title={t("receipt.title")}
      description={t(`receipt.severity.${severity}`)}
    >
      <FactGrid columns={3}>
        <Fact label={t("receipt.datasets")}>{receipt.datasetsInterned}</Fact>
        <Fact label={t("receipt.fields_masked")}>{receipt.fieldsMasked}</Fact>
        <Fact label={t("receipt.fields_cleartext")}>
          {receipt.fieldsCleartext}
        </Fact>
        <Fact label={t("receipt.verbs")}>
          {receipt.verbsExecuted.join(", ") || t("receipt.none")}
        </Fact>
        <Fact label={t("receipt.pseudonym")}>
          {t(
            receipt.pseudonymProjectionUsed ? "receipt.used" : "receipt.unused",
          )}
        </Fact>
        {prompt.length > 0 && (
          <Fact label={t("receipt.prompt_masked")}>
            {formatMaskedSpans(prompt)}
          </Fact>
        )}
        {context.length > 0 && (
          <Fact label={t("receipt.context_masked")}>
            {formatMaskedSpans(context)}
          </Fact>
        )}
        {(receipt.identityValuesOnWire ?? 0) > 0 && (
          <Fact label={t("receipt.identity")}>
            {receipt.identityValuesOnWire}
          </Fact>
        )}
        {(factCheck?.requests ?? 0) > 0 && (
          <Fact label={t("receipt.fact_check")}>
            {t("receipt.fact_check_requests", {
              count: factCheck?.requests ?? 0,
            })}
          </Fact>
        )}
        {admin.length > 0 && (
          <Fact label={t("receipt.admin_cleared")}>{admin.length}</Fact>
        )}
      </FactGrid>
      <Lines
        title={t("receipt.bypassed")}
        lines={(receipt.bypassedTools ?? []).map((entry) => (
          <Code key={entry.toolName} size={12} color="text">
            {entry.toolName}
          </Code>
        ))}
      />
      <Lines
        title={t("receipt.structured")}
        lines={(receipt.structuredPayloads ?? []).map(
          (entry) => `${entry.serverName} · ${entry.toolName}`,
        )}
      />
      <Lines
        title={t("receipt.tool_errors")}
        lines={(receipt.toolErrors ?? []).map(
          (entry) => `${entry.toolName}: ${toolErrorText(entry)}`,
        )}
      />
      <Stack gap={4}>
        {receiptExplainerKeys(receipt).map((key) => (
          <Hint key={key}>{t(`receipt.explain.${key}`)}</Hint>
        ))}
      </Stack>
      {receiptId && (
        <TextLink
          className="self-start"
          href={evidenceHref(receiptId)}
          icon="arrow-right"
        >
          {t("receipt.full")}
        </TextLink>
      )}
    </Pane>
  );
}

/** A value the shield missed. Lands in the review queue under Meldungen. */
export function MissReport({
  turnId,
  onClose,
}: {
  turnId?: string;
  onClose: () => void;
}) {
  const t = useTranslations("workbench");
  const [term, setTerm] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  const submit = async () => {
    setBusy(true);
    setError(undefined);
    await createMissReport({
      term: term.trim(),
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(turnId ? { turnId } : {}),
    })
      .then((report) => {
        setSent(true);
        return report;
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  if (sent) {
    return (
      <Modal
        open
        onClose={onClose}
        title={t("report.sent_title")}
        description={t("report.sent")}
        footer={
          <Button variant="ghost" onClick={onClose}>
            {t("button.close")}
          </Button>
        }
      />
    );
  }

  return (
    <Modal
      open
      width={520}
      onClose={busy ? undefined : onClose}
      title={t("report.title")}
      description={t("report.hint")}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("button.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={term.trim().length === 0}
            onClick={() => void submit()}
          >
            {t("report.submit")}
          </Button>
        </>
      }
    >
      <Field label={t("report.term")} required>
        <TextInput
          maxLength={TERM_MAX_LENGTH}
          autoComplete="off"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />
      </Field>
      <Field label={t("report.context")} qualifier={t("memory.optional")}>
        <TextInput
          maxLength={SUMMARY_MAX_LENGTH}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      {Boolean(error) && <ErrorBlock error={error} />}
    </Modal>
  );
}
