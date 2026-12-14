"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Hint,
  Pre,
  ProcessParked,
  Row,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
} from "@/components/ui";
import { type ConductorRunResult, respondToAwait } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { apiCode, type FlowAwait, listFlowAwaits } from "./api";
import { useErrorCodeText } from "./run-chain";
import { RunFollowUps, RunSourceLink } from "./run-chain-links";
import {
  readContentRemoval,
  readDiscretionRefusal,
  readRunLabels,
} from "./run-discretion";
import { type RunGraphInfo, RunResults } from "./run-results";
import { actorLabel, isActiveRun, RunStatus } from "./run-status";
import { useClickGuard } from "./use-click-guard";
import { useWhen } from "./when";

const STUCK_CODES = new Set([
  "ambiguous_guards",
  "no_transition_no_fallback",
  "postcondition_unmet_no_fallback",
  "fallback_transition_missing",
]);

const OUTCOME_TONE = { met: "ok", unmet: "warn" } as const;

function Outcome({ value }: { value: string | null }) {
  const t = useTranslations("workflows");
  if (value === "met" || value === "unmet") {
    return (
      <Status tone={OUTCOME_TONE[value]}>{t(`run.outcome_${value}`)}</Status>
    );
  }
  if (value === null)
    return <Status tone="rest">{t("run.outcome_open")}</Status>;
  if (STUCK_CODES.has(value)) {
    return <Status tone="down">{t(`run.stuck_${value}`)}</Status>;
  }
  return (
    <Status tone="rest">{value === "n/a" ? t("run.outcome_na") : value}</Status>
  );
}

type OpenAwaits = { open: FlowAwait | undefined; reload: () => void };

/**
 * A waiting run is parked on a person, not failed. Answering the open request
 * from here continues the run where it stands; the server has no other resume.
 */
function ParkedRun({
  awaits,
  onChanged,
}: {
  awaits: OpenAwaits;
  onChanged?: () => void;
}) {
  const t = useTranslations("workflows");
  const guard = useClickGuard();
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [failure, setFailure] = useState<unknown>(undefined);
  const open = awaits.open;

  const respond = useCallback(
    async (awaitId: string, approved: boolean) => {
      if (!guard()) return;
      setBusy(approved ? "approve" : "reject");
      setFailure(undefined);
      await respondToAwait(awaitId, { approved })
        .then(() => onChanged?.())
        .catch((error: unknown) => {
          setFailure(error);
          awaits.reload();
        });
      setBusy(null);
    },
    [awaits, guard, onChanged],
  );

  return (
    <ProcessParked
      title={t("run.parked_title")}
      action={
        open ? (
          <Row gap={8}>
            <Button
              size={32}
              variant="ghost"
              loading={busy === "reject"}
              disabled={busy !== null}
              onClick={() => void respond(open.id, false)}
            >
              {t("run.parked_reject")}
            </Button>
            <Button
              size={32}
              variant="primary"
              loading={busy === "approve"}
              disabled={busy !== null}
              onClick={() => void respond(open.id, true)}
            >
              {t("run.parked_approve")}
            </Button>
          </Row>
        ) : (
          <Button size={32} href="/flows/approvals">
            {t("run.parked_open_approvals")}
          </Button>
        )
      }
    >
      <Stack gap={8}>
        <span>{open?.message || t("run.parked_body")}</span>
        {failure !== undefined && (
          <ErrorBlock
            error={failure}
            what={
              apiCode(failure) === "conductor.await_not_pending"
                ? t("run.await_gone")
                : apiCode(failure) === "conductor.await_forbidden"
                  ? t("run.await_forbidden")
                  : undefined
            }
          />
        )}
      </Stack>
    </ProcessParked>
  );
}

export type RunTraceProps = {
  result: ConductorRunResult;
  /** Called after a parked run was answered. */
  onChanged?: () => void;
  /** Right end of the status row: „Lauf abbrechen“. */
  action?: React.ReactNode;
  /** ADR 0417 — with the workflow's slug the trace shows phases, items and
   *  messages where the steps report them. */
  slug?: string;
  /** Phases and labels, when the caller has the graph already. */
  graphInfo?: RunGraphInfo;
};

/** The step a person still has to answer; the server records it afterwards. */
function OpenStep({ item, seq }: { item: FlowAwait; seq: number }) {
  const t = useTranslations("workflows");
  const holders = (item.resolvedHolders ?? []).join(", ");
  return (
    <tr>
      <Td strong>
        <code className="font-mono text-13 text-text">{seq}</code>
      </Td>
      <Td>
        <code className="font-mono text-13 text-ink">{item.stepId}</code>
      </Td>
      <Td>
        {item.principalKind === "group" ? (
          <>
            {t("run.actor_group")}{" "}
            <Code size={13} color="text">
              {item.principalRef}
            </Code>
          </>
        ) : (
          item.principalRef
        )}
        {holders && ` · ${holders}`}
      </Td>
      <Td>
        <Outcome value={null} />
      </Td>
      <Td>–</Td>
      <Td>–</Td>
    </tr>
  );
}

/**
 * The cause as text. The stored code is a catalog key the kernel may extend, so
 * an unknown one shows as itself; the message is supporting detail only.
 */
function Reason({
  code,
  message,
  detail,
  empty,
}: {
  code: string | null | undefined;
  message: string | null | undefined;
  detail?: unknown;
  empty: string;
}) {
  const text = useErrorCodeText();
  if (!code && !message) return <span>{empty}</span>;
  const refusal = readDiscretionRefusal(code, detail);
  return (
    <span className="flex flex-col gap-2">
      <span>{text(code ?? null)}</span>
      {refusal ? (
        <RefusalDetail refusal={refusal} />
      ) : (
        message && (
          <span className="text-13 break-words text-meta" title={message}>
            {message}
          </span>
        )
      )}
    </span>
  );
}

/** ADR 0438 — where a refused flow was meant to go and why, per label. */
function RefusalDetail({
  refusal,
}: {
  refusal: NonNullable<ReturnType<typeof readDiscretionRefusal>>;
}) {
  const t = useTranslations("workflows");
  const egressKey = `run.refused_egress.${refusal.egress ?? ""}`;
  const reasonText = (reason: string) => {
    const key = `run.refused_reason.${reason}`;
    return t.has(key) ? t(key) : reason.replace(/_/g, " ");
  };
  return (
    <span className="flex flex-col gap-2 text-13 text-meta">
      {refusal.target && (
        <span>
          {t.has(egressKey) ? t(egressKey) : refusal.egress}{" "}
          <Code size={13} color="text">
            {refusal.target}
          </Code>
        </span>
      )}
      {refusal.reasons.map(({ label, reason }) => (
        <span key={`${label}:${reason}`} className="break-words">
          <Code size={13} color="text">
            {label}
          </Code>
          {reason && ` · ${reasonText(reason)}`}
        </span>
      ))}
    </span>
  );
}

/** ADR 0438 / ADR 0443 — the run's labels, or that the retention emptied it. */
function RunDiscretionNotes({ run }: { run: ConductorRunResult["run"] }) {
  const t = useTranslations("workflows");
  const when = useWhen();
  const removal = readContentRemoval(run);
  if (removal) {
    return (
      <Hint>
        {removal.days === null
          ? t("run.content_removed_at", { removed: when(removal.removedAt) })
          : t("run.content_removed", {
              days: removal.days,
              removed: when(removal.removedAt),
            })}
      </Hint>
    );
  }
  const labels = readRunLabels(run);
  if (!labels || labels.length === 0) return null;
  return (
    <Row gap={8}>
      <Hint>{t("run.labels")}</Hint>
      {labels.map((label) => (
        <Code key={label.id} size={13} color="text">
          {label.id}
        </Code>
      ))}
    </Row>
  );
}

/** One run: status, trigger, times, current step, steps, context on demand. */
export function RunTrace({
  result,
  onChanged,
  action,
  slug,
  graphInfo,
}: RunTraceProps) {
  const t = useTranslations("workflows");
  const when = useWhen();
  const { run, steps } = result;
  const waiting = run.status === "waiting";
  const awaits = useResource(
    () => (waiting ? listFlowAwaits() : Promise.resolve([])),
    [waiting],
  );
  const open = awaits.data?.find((item) => item.runId === run.id);
  const openStep = steps.some((step) => step.stepId === open?.stepId)
    ? undefined
    : open;
  const triggerKey = `trigger.${run.triggerKind}`;
  const stepsView = <StepTable result={result} openStep={openStep} />;
  return (
    <Stack>
      <Row gap={12} justify="between">
        <RunStatus status={run.status} />
        <Hint>
          {t("run.meta", {
            trigger:
              (t.has(triggerKey) ? t(triggerKey) : run.triggerKind) +
              (run.triggerKind === "cron"
                ? ` · ${run.triggerSource?.timezone ?? "UTC"}`
                : ""),
            started: when(run.startedAt, true),
          })}
          {run.endedAt
            ? ` · ${t("run.ended", { ended: when(run.endedAt, true) })}`
            : ""}
          {run.currentStepId && (
            <>
              {` · ${t("run.current_step")} `}
              <Code size={13} color="text">
                {run.currentStepId}
              </Code>
            </>
          )}
        </Hint>
        {action}
      </Row>
      {run.status === "failed" && (
        <Row gap={8}>
          <Hint>{t("run.reason")}</Hint>
          <Reason
            code={run.errorCode}
            message={run.errorMessage}
            empty={t("run.reason_unknown")}
          />
        </Row>
      )}
      <RunDiscretionNotes run={run} />
      <RunSourceLink run={run} />
      {slug && <RunFollowUps run={run} slug={slug} />}
      {run.cancelRequestedAt && isActiveRun(run.status) && (
        <Hint>{t("run.cancel_pending")}</Hint>
      )}
      {waiting && !run.cancelRequestedAt && (
        <ParkedRun
          awaits={{ open, reload: () => void awaits.reload() }}
          onChanged={onChanged}
        />
      )}
      {slug ? (
        <RunResults
          slug={slug}
          result={result}
          graphInfo={graphInfo}
          steps={stepsView}
        />
      ) : (
        stepsView
      )}
    </Stack>
  );
}

function StepTable({
  result,
  openStep,
}: {
  result: ConductorRunResult;
  openStep: FlowAwait | undefined;
}) {
  const t = useTranslations("workflows");
  const [showContext, setShowContext] = useState(false);
  const { run, steps } = result;
  return (
    <Stack>
      {steps.length === 0 && !openStep ? (
        <Hint>{t("run.no_steps")}</Hint>
      ) : (
        <TableScroll>
          <Table rowHeight={44}>
            <thead>
              <tr>
                <Th>{t("run.col_seq")}</Th>
                <Th>{t("run.col_step")}</Th>
                <Th>{t("run.col_actor")}</Th>
                <Th>{t("run.col_postcondition")}</Th>
                <Th>{t("run.col_transition")}</Th>
                <Th>{t("run.col_reason")}</Th>
              </tr>
            </thead>
            <tbody>
              {steps.map((step) => (
                <tr key={step.id}>
                  <Td strong>
                    <code className="font-mono text-13 text-text">
                      {step.seq}
                    </code>
                  </Td>
                  <Td>
                    <code className="font-mono text-13 text-ink">
                      {step.stepId}
                    </code>
                  </Td>
                  <Td>{actorLabel(step.actor)}</Td>
                  <Td>
                    <Outcome value={step.postconditionOutcome} />
                  </Td>
                  <Td>
                    {step.transitionTaken ? (
                      <code className="font-mono text-13 text-text">
                        {step.transitionTaken}
                      </code>
                    ) : (
                      "–"
                    )}
                  </Td>
                  <Td>
                    <Reason
                      code={step.errorCode}
                      message={step.errorMessage}
                      detail={step.errorDetail}
                      empty="–"
                    />
                  </Td>
                </tr>
              ))}
              {openStep && <OpenStep item={openStep} seq={steps.length + 1} />}
            </tbody>
          </Table>
        </TableScroll>
      )}
      <TextLink
        icon="chevron-down"
        onClick={() => setShowContext(!showContext)}
      >
        {t("run.context")}
      </TextLink>
      {showContext && <Pre>{JSON.stringify(run.context, null, 2)}</Pre>}
    </Stack>
  );
}
