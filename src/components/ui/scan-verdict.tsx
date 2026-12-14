"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button } from "./button";
import { Status, type StatusTone } from "./status";

export const SCAN_VERDICTS = [
  "no_signals",
  "flagged",
  "high_risk",
  "scan_failed",
  "too_large_to_scan",
  "pending",
  "not_yet_scanned",
] as const;

export type ScanVerdictValue = (typeof SCAN_VERDICTS)[number];

const TONE: Record<ScanVerdictValue, StatusTone> = {
  no_signals: "neutral",
  flagged: "warn",
  high_risk: "down",
  scan_failed: "down",
  too_large_to_scan: "warn",
  pending: "rest",
  not_yet_scanned: "rest",
};

/** Verdicts an administrator can acknowledge. */
export function canAcknowledge(verdict: ScanVerdictValue): boolean {
  return (
    verdict === "flagged" ||
    verdict === "high_risk" ||
    verdict === "scan_failed" ||
    verdict === "too_large_to_scan"
  );
}

/**
 * Fail-closed release rule. Nothing unscanned goes through; risky verdicts need
 * a current receipt. Revoking is always possible and not covered here.
 */
export function isReleaseBlocked(
  verdict: ScanVerdictValue,
  acknowledged = false,
): boolean {
  if (verdict === "not_yet_scanned" || verdict === "pending") return true;
  if (verdict === "flagged" || verdict === "no_signals") return false;
  return !acknowledged;
}

export type ScanVerdictProps = {
  verdict: ScanVerdictValue;
  /** A current receipt exists. It is bound to the content. */
  acknowledged?: boolean;
  /** The receipt no longer matches the content. */
  stale?: boolean;
};

/** Security verdict in words. Never say „sicher“. */
export function ScanVerdict({
  verdict,
  acknowledged,
  stale,
}: ScanVerdictProps) {
  const t = useTranslations("global");
  return (
    <span className="inline-flex items-center">
      <Status tone={TONE[verdict]}>{t(`verdict.${verdict}`)}</Status>
      {(acknowledged || stale) && (
        <span className="ml-8 text-12 text-meta">
          {t(stale ? "verdict.stale" : "verdict.acknowledged")}
        </span>
      )}
    </span>
  );
}

export type ScanAcknowledgeProps = {
  verdict: ScanVerdictValue;
  acknowledged?: boolean;
  /** Runs after the second click. */
  onAcknowledge: () => void;
  busy?: boolean;
};

/** Two steps: „Risiko quittieren“, then „Wirklich quittieren“. */
export function ScanAcknowledge({
  verdict,
  acknowledged,
  onAcknowledge,
  busy,
}: ScanAcknowledgeProps) {
  const t = useTranslations("global");
  const [armed, setArmed] = useState(false);

  if (acknowledged) return <ScanVerdict verdict={verdict} acknowledged />;
  if (!canAcknowledge(verdict)) return <ScanVerdict verdict={verdict} />;

  return armed ? (
    <Button
      variant="danger"
      size={32}
      loading={busy}
      onClick={onAcknowledge}
      onBlur={() => setArmed(false)}
    >
      {t("button.acknowledge_confirm")}
    </Button>
  ) : (
    <Button size={32} loading={busy} onClick={() => setArmed(true)}>
      {t("button.acknowledge")}
    </Button>
  );
}
