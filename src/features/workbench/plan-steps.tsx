"use client";

import { useTranslations } from "next-intl";

import { AgentRail, Status, type StatusTone } from "@/components/ui";
import type { PlanSnapshot } from "@/lib/core/chat-sessions";

const TONE: Record<string, StatusTone> = {
  done: "ok",
  in_progress: "neutral",
  failed: "down",
  skipped: "rest",
  pending: "rest",
};

export function sortedSteps(plan: PlanSnapshot) {
  return [...plan.steps].sort((a, b) => a.order - b.order);
}

/**
 * The counts behind "Plan 1/3 · 2 skipped". A finished turn sets every step
 * it did not reach to `skipped`, a step whose tool failed is `failed`, so
 * done alone reads as an unfinished plan.
 */
export function planCounts(plan: PlanSnapshot): {
  done: number;
  failed: number;
  skipped: number;
  total: number;
} {
  const count = (status: string) =>
    plan.steps.filter((step) => step.status === status).length;
  return {
    done: count("done"),
    failed: count("failed"),
    skipped: count("skipped"),
    total: plan.steps.length,
  };
}

function activeStep(plan: PlanSnapshot, running: boolean): number {
  const steps = sortedSteps(plan);
  const open = steps.findIndex(
    (step) => step.status === "in_progress" || step.status === "pending",
  );
  if (open === -1) return steps.length;
  return running ? open : -1;
}

/** The agent dot walks the plan while idaria works on it. */
export function PlanSteps({
  plan,
  running,
}: {
  plan: PlanSnapshot;
  running: boolean;
}) {
  const t = useTranslations("workbench");
  const steps = sortedSteps(plan);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <AgentRail
        active={activeStep(plan, running)}
        thinking={running}
        rows={steps.map((step, index) => (
          <div
            key={step.stepExternalId}
            className="flex flex-col gap-1 py-4 text-13"
          >
            <span
              className={
                step.status === "skipped"
                  ? "text-meta line-through"
                  : "text-ink"
              }
            >
              {index + 1}. {step.goal}
            </span>
            <Status tone={TONE[step.status] ?? "rest"} size={12}>
              {t(`plan.status.${TONE[step.status] ? step.status : "pending"}`)}
            </Status>
          </div>
        ))}
      />
      {plan.reusedProcessTitle && (
        <span className="text-12 text-meta">
          {t("plan.reused", { title: plan.reusedProcessTitle })}
        </span>
      )}
    </div>
  );
}
