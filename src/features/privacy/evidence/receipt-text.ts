import type {
  PrivacyReceipt,
  PromptMaskedSpanInfo,
  ToolErrorEntry,
} from "@/lib/core/chat-sessions";
import type { ReceiptsPageDto } from "@/lib/core/receipts";

import type { Translate } from "../fields/field-text";

export type Severity = {
  key: "breach" | "bypass" | "unprotected" | "name_failed" | "normal";
  tone: "down" | "warn" | "neutral";
};

/** Violation beats bypass and unprotected, those beat name detection. */
export function severityOf(receipt: PrivacyReceipt): Severity {
  if ((receipt.identityValuesOnWire ?? 0) > 0) {
    return { key: "breach", tone: "down" };
  }
  if ((receipt.bypassedTools ?? []).length > 0) {
    return { key: "bypass", tone: "warn" };
  }
  if (receipt.unprotected === true) {
    return { key: "unprotected", tone: "warn" };
  }
  if (receipt.nameDetector === "failed") {
    return { key: "name_failed", tone: "warn" };
  }
  return { key: "normal", tone: "neutral" };
}

const ATTENTION_ORDER = [
  "breach",
  "bypass",
  "unprotected",
  "name_failed",
] as const;

/**
 * The gravest finding of one page. With more receipts behind it the sentence
 * names the window, because the count is not the total.
 */
export function receiptAttention(
  page: ReceiptsPageDto,
  t: Translate,
): string | undefined {
  const counts = new Map<Severity["key"], number>();
  for (const { receipt } of page.items) {
    const { key } = severityOf(receipt);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const key = ATTENTION_ORDER.find((value) => counts.has(value));
  if (!key) return undefined;
  const count = counts.get(key) ?? 0;
  return page.nextCursor
    ? t(`situation.${key}_recent`, { count, scanned: page.items.length })
    : t(`situation.${key}`, { count });
}

/** Each line states only what this receipt shows happened. */
export function explainerKeys(receipt: PrivacyReceipt): string[] {
  const keys: string[] = [];
  const bypassed =
    (receipt.bypassedTools ?? []).length > 0 || receipt.unprotected === true;
  const interned = receipt.datasetsInterned > 0;
  const prompt = (receipt.maskedPromptSpans ?? []).length > 0;
  const context = (receipt.maskedContextSpans ?? []).length > 0;
  if ((receipt.identityValuesOnWire ?? 0) > 0) keys.push("breach");
  if (interned) keys.push(bypassed ? "mixed" : "digest");
  if (bypassed) keys.push("bypassed");
  if (prompt) keys.push("prompt");
  if (context) keys.push("context");
  if (receipt.nameDetector === "failed") keys.push("name_failed");
  else if (receipt.nameDetector === "unconfigured" && (prompt || context)) {
    keys.push("name_off");
  }
  if ((receipt.structuredPayloads ?? []).length > 0) keys.push("structured");
  if ((receipt.verifierEgress?.requests ?? 0) > 0) keys.push("fact_check");
  if ((receipt.toolErrors ?? []).length > 0) keys.push("tool_errors");
  return keys;
}

/** `3 (2 × Person, 1 × E-Mail)`; the type set is open. */
export function spansText(
  spans: readonly PromptMaskedSpanInfo[],
  t: Translate,
): string {
  const byType = new Map<string, number>();
  for (const span of spans) {
    byType.set(span.type, (byType.get(span.type) ?? 0) + 1);
  }
  const types = [...byType.entries()]
    .map(([type, count]) => {
      const key = `span_type.${type}`;
      return `${count} × ${t.has(key) ? t(key) : type}`;
    })
    .join(", ");
  return t("detail.spans", { count: spans.length, types });
}

export function outcomeText(entry: ToolErrorEntry, t: Translate): string {
  if (entry.outcome !== "redacted") return t(`outcome.${entry.outcome}`);
  const spans = entry.redactedSpans ?? [];
  return spans.length > 0
    ? t("outcome.redacted", { spans: spansText(spans, t) })
    : t("outcome.checked");
}

export function shortTurnId(id: string): string {
  return id.length > 16 ? `${id.slice(0, 9)}…${id.slice(-3)}` : id;
}
