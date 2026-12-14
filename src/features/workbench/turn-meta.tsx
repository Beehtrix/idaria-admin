"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Code, Icon } from "@/components/ui";
import type { Message } from "@/lib/core/chat-sessions";
import { decisionBadgeView } from "@/lib/core/decision-badge";

import { planDone, PlanSteps } from "./plan-steps";

function Toggle({
  open,
  bare,
  onToggle,
  children,
}: {
  open: boolean;
  /** Without the chevron. */
  bare?: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="inline-flex cursor-pointer items-center gap-4 border-0 bg-transparent p-0 text-12 text-meta hover:text-ink"
    >
      {children}
      {!bare && (
        <Icon name={open ? "chevron-down" : "chevron-right"} size={11} />
      )}
    </button>
  );
}

function Routing({ routing }: { routing: NonNullable<Message["routing"]> }) {
  const t = useTranslations("workbench");
  if (routing.reason === "provider_fallback") {
    return (
      <span
        title={t("meta.provider_fallback_hint", {
          model: routing.model,
          provider: routing.provider ?? "",
        })}
      >
        {t("meta.provider_fallback", { model: routing.model })}
      </span>
    );
  }
  return (
    <span title={routing.classifierModel}>
      {t("meta.triage", {
        bucket: t(`meta.bucket.${routing.bucket}`),
        model: routing.model,
      })}
    </span>
  );
}

function WorkingMode({ mode }: { mode: NonNullable<Message["workingMode"]> }) {
  const t = useTranslations("workbench");
  if (mode.bucket !== "matched" || !mode.modeName) return null;
  return (
    <span
      title={t("meta.working_mode_title", {
        classifier: mode.classifierModel,
      })}
    >
      {t("meta.working_mode", { name: mode.modeName })}
    </span>
  );
}

function decisionText(
  view: NonNullable<ReturnType<typeof decisionBadgeView>>,
  t: ReturnType<typeof useTranslations>,
): string {
  const parts = [`${view.provider} → ${t(`meta.decision.${view.state}`)}`];
  if (view.state === "model" && view.route) {
    parts.push(t(`meta.bucket.${view.route}`));
  }
  if (view.state !== "model" && view.tool) parts.push(view.tool);
  if (view.direct) parts.push(t("meta.decision.direct"));
  parts.push(
    t("meta.decision.stats", {
      confidence: view.confidencePct,
      ms: view.ms,
    }),
  );
  return parts.join(" · ");
}

function DecisionSteps({
  view,
}: {
  view: NonNullable<ReturnType<typeof decisionBadgeView>>;
}) {
  const t = useTranslations("workbench");
  return (
    <ul className="m-0 grid list-none grid-cols-[100px_1fr_auto] gap-x-12 gap-y-4 p-0 text-12 text-meta">
      {view.steps?.map((step, index) => (
        <li key={`${step.task}-${index}`} className="contents">
          <span>{t(`meta.decision.task.${step.task}`)}</span>
          <Code size={12} color="text">
            {step.choiceKey
              ? t(`meta.decision.choice.${step.choiceKey}`)
              : step.choice}
          </Code>
          <span className="tabular-nums">
            {t("meta.decision.stats", {
              confidence: step.confidencePct,
              ms: step.ms,
            })}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One quiet line above an answer: how the turn was routed. */
export function TurnMeta({ message }: { message: Message }) {
  const t = useTranslations("workbench");
  const running = message.streaming === true;
  const [planChoice, setPlanChoice] = useState<boolean | null>(null);
  const planOpen = planChoice ?? running;
  const [stepsOpen, setStepsOpen] = useState(false);
  const view = decisionBadgeView(message.fastLaneDecision);
  const plan = message.plan;
  const proactive = message.proactive;
  const dropped = proactive?.droppedAttachments ?? 0;
  const hasPlan = plan !== undefined && plan.steps.length > 0;
  const hasLine =
    proactive ||
    view ||
    message.routing ||
    message.workingMode?.modeName ||
    hasPlan;
  if (!hasLine) return null;
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <div className="flex flex-wrap items-center gap-16 text-12 text-meta">
        {proactive && (
          <span>
            {proactive.routineName
              ? t("meta.routine", { name: proactive.routineName })
              : t("meta.routine_plain")}
          </span>
        )}
        {view && (
          <span title={view.model}>
            {decisionText(view, t)}
            {view.steps && " "}
          </span>
        )}
        {view?.steps && (
          <Toggle open={stepsOpen} onToggle={() => setStepsOpen(!stepsOpen)}>
            {t("meta.decision.steps")}
          </Toggle>
        )}
        {message.routing && <Routing routing={message.routing} />}
        {message.workingMode && <WorkingMode mode={message.workingMode} />}
        {hasPlan && (
          <Toggle
            bare
            open={planOpen}
            onToggle={() => setPlanChoice(!planOpen)}
          >
            {t("meta.plan", {
              done: planDone(plan),
              total: plan.steps.length,
            })}
          </Toggle>
        )}
      </div>
      {dropped > 0 && (
        <span className="text-12 text-meta">
          {t("meta.dropped_attachments", { count: dropped })}
        </span>
      )}
      {proactive?.droppedInteractive !== undefined && (
        <span className="text-12 text-meta">
          {t("meta.dropped_interactive", {
            kind: proactive.droppedInteractive,
          })}
        </span>
      )}
      {stepsOpen && view && <DecisionSteps view={view} />}
      {planOpen && hasPlan && <PlanSteps plan={plan} running={running} />}
    </div>
  );
}
