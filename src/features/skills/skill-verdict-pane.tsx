"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Button,
  ConfirmAction,
  Fact,
  FactGrid,
  Hint,
  InlineNotice,
  Pane,
  ProgressBeam,
  Prose,
  Row,
  ScanVerdict,
  Stack,
  TextLink,
} from "@/components/ui";
import {
  acknowledgeSkillVerdict,
  type SkillNode,
  type SkillVerdict,
  triggerSkillVerdictLlmScan,
} from "@/lib/core/agent-builder";
import {
  parseScanFailureCode,
  redactProviderInternals,
} from "@/lib/core/scan-failure";

import { RiskCode } from "./risk-codes";
import { SkillError } from "./skill-error";
import { canAcknowledgeSkill, toVerdict, verdictSign } from "./verdict";

const POLL_MS = 2000;
const POLL_ATTEMPTS = 15;

const MOMENT = {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
} as const;

/** Polls while a scan runs, also one started before this page was opened. */
function useScanPolling(scanning: boolean, onReload: () => Promise<void>) {
  const [expired, setExpired] = useState(false);
  const reload = useRef(onReload);
  useEffect(() => {
    reload.current = onReload;
  });

  useEffect(() => {
    if (!scanning) return undefined;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > POLL_ATTEMPTS) {
        clearInterval(timer);
        setExpired(true);
        return;
      }
      void reload.current();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [scanning]);

  return { expired, reset: () => setExpired(false) };
}

export function SkillVerdictPane({
  skill,
  verdict,
  dirty,
  onReload,
  onAcknowledged,
}: {
  skill: SkillNode;
  verdict: SkillVerdict | undefined;
  dirty: boolean;
  onReload: () => Promise<void>;
  onAcknowledged: (answer: SkillVerdict) => void;
}) {
  const t = useTranslations("skills");
  const tGlobal = useTranslations("global");
  const format = useFormatter();
  const [error, setError] = useState<unknown>();
  const severity = toVerdict(verdict?.severity);
  const llm = verdict?.llm;
  // A pending deep scan hides behind a worse regex verdict in the combination.
  const scanning = severity === "pending" || llm?.severity === "pending";
  const { expired, reset } = useScanPolling(scanning, onReload);
  const failure = parseScanFailureCode(llm?.rationale);
  const codes = verdict?.riskCodes ?? [];
  const excerpts = (skill.risks ?? []).map((risk) => risk.excerpt);

  const acknowledge = () =>
    acknowledgeSkillVerdict(skill.id)
      // The answer only knows the regex verdict, the detail read combines it.
      .then(async (answer) => {
        onAcknowledged(answer);
        await onReload();
      });

  const scan = async () => {
    setError(undefined);
    reset();
    await triggerSkillVerdictLlmScan(skill.id)
      .then(onReload)
      .catch((cause: unknown) => setError(cause));
  };

  return (
    <Pane
      title={t("title.verdict")}
      tone={verdictSign(severity)}
      pad={16}
      gap={10}
    >
      <Stack>
        <Row gap={12}>
          <ScanVerdict
            verdict={severity}
            acknowledged={Boolean(verdict?.acknowledgedAt)}
          />
          {verdict?.computedAt && (
            <Hint>
              {t("verdict.computed_at", {
                date: format.dateTime(new Date(verdict.computedAt), MOMENT),
              })}
            </Hint>
          )}
          {verdict?.acknowledgedAt && (
            <Hint>
              {t("verdict.acknowledged_by", {
                name: verdict.acknowledgedBy ?? t("verdict.unknown_person"),
                date: format.dateTime(new Date(verdict.acknowledgedAt), MOMENT),
              })}
            </Hint>
          )}
        </Row>

        {llm && llm.severity !== "pending" && !failure && (
          <Hint>
            {t("verdict.llm_result", {
              verdict: tGlobal(`verdict.${toVerdict(llm.severity)}`),
              date: format.dateTime(new Date(llm.computedAt), MOMENT),
            })}
          </Hint>
        )}

        {codes.length > 0 && (
          <Row gap={8}>
            {codes.map((code) => (
              <RiskCode
                key={code}
                code={code}
                danger={severity === "high_risk"}
              />
            ))}
            <Hint>{t("verdict.signal_no_proof")}</Hint>
          </Row>
        )}

        {failure && (
          <InlineNotice
            tone="warn"
            title={t(`scan_failure.${failure}`)}
            actions={
              failure === "auth" ? (
                <TextLink href="/system/llm" icon="arrow-right">
                  {t("scan_failure.fix_provider")}
                </TextLink>
              ) : undefined
            }
          />
        )}
        {!failure && llm?.rationale && (
          <Prose>{redactProviderInternals(llm.rationale)}</Prose>
        )}
        {!failure &&
          !llm?.rationale &&
          excerpts.map((excerpt, index) => (
            <Prose key={index}>{t("verdict.excerpt", { excerpt })}</Prose>
          ))}

        {scanning && !expired && <ProgressBeam label={t("verdict.scanning")} />}
        {scanning && expired && (
          <InlineNotice
            tone="info"
            title={t("verdict.scan_slow")}
            actions={
              <Button size={32} onClick={() => void onReload()}>
                {t("button.check_again")}
              </Button>
            }
          >
            {t("verdict.scan_slow_hint")}
          </InlineNotice>
        )}

        <Row gap={10}>
          {canAcknowledgeSkill(severity) && !verdict?.acknowledgedAt && (
            <ConfirmAction
              level={1}
              confirmVariant="primary"
              title={t("confirm.acknowledge_title")}
              confirmLabel={t("button.acknowledge_confirm")}
              onConfirm={acknowledge}
              trigger={({ start, busy }) => (
                <Button
                  size={32}
                  loading={busy}
                  disabled={dirty}
                  onClick={start}
                >
                  {t("button.acknowledge")}
                </Button>
              )}
            >
              <Hint>{t("confirm.acknowledge_text")}</Hint>
            </ConfirmAction>
          )}
          <ConfirmAction
            level={1}
            confirmVariant="primary"
            title={t("confirm.scan_title", { name: skill.name })}
            confirmLabel={t("button.scan")}
            onConfirm={scan}
            trigger={({ start, busy }) => (
              <Button
                variant="ghost"
                size={32}
                loading={busy}
                disabled={scanning || dirty}
                onClick={start}
              >
                {t("button.scan")}
              </Button>
            )}
          >
            <Stack>
              <FactGrid>
                <Fact label={t("confirm.scan_scope")}>
                  {t("confirm.scan_scope_value", {
                    count: skill.body.length,
                  })}
                </Fact>
                <Fact label={t("confirm.scan_cost")}>
                  {t("confirm.scan_cost_value")}
                </Fact>
              </FactGrid>
              <Hint>{t("confirm.scan_hint")}</Hint>
            </Stack>
          </ConfirmAction>
          <Hint>
            {dirty ? t("verdict.save_first") : t("verdict.scan_cost_hint")}
          </Hint>
        </Row>

        {Boolean(error) && (
          <SkillError error={error} what={t("error.scan_failed")} />
        )}
      </Stack>
    </Pane>
  );
}
