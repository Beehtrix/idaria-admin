"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { BroadReachGuard } from "../shared/broad-reach";
import {
  compileWorkforcePlan,
  generateWorkforcePlan,
  runWorkforceStep,
  type WorkforcePlan,
  type WorkforcePlanResult,
} from "./workforce-plan-api";
import {
  initialRuns,
  type StepRun,
  withRunState,
} from "./workforce-plan-logic";
import { planDrafts } from "./workforce-plan-overlay";

/**
 * `idle`: no plan. `thinking`: the model writes one. `preview`: the plan is
 * on the canvas. `applying`: the steps run. `done`: a run ended.
 */
export type WorkforcePhase =
  "idle" | "thinking" | "preview" | "applying" | "done";

export type PlannedWorkforce = WorkforcePlanResult & { plan: WorkforcePlan };

const isPlanned = (result: WorkforcePlanResult): result is PlannedWorkforce =>
  result.plan !== null;

export type WorkforcePlanOptions = {
  guard: BroadReachGuard;
  agentName: (slug: string) => string;
  /** The sentence for a failed step. */
  errorText: (cause: unknown) => string;
  /** The sentence for a grant the administrator did not confirm. */
  declinedText: string;
  /** After steps ran: the canvas reads everything again. */
  onApplied: () => Promise<void>;
};

/**
 * Prompt to workforce, as state: a prompt becomes a plan, the administrator
 * changes it, and only then the steps run, one call of an existing admin
 * route after the other. A failed step stops the run; compiling again lists
 * what is still missing.
 */
export function useWorkforcePlan(options: WorkforcePlanOptions) {
  const [phase, setPhase] = useState<WorkforcePhase>("idle");
  const [result, setResult] = useState<PlannedWorkforce | null>(null);
  const [runs, setRuns] = useState<readonly StepRun[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [checking, setChecking] = useState(false);
  // The shown plan was edited but the kernel has not checked it: its steps
  // still belong to the previous plan, so nothing may run.
  const [stale, setStale] = useState(false);

  const show = useCallback((next: WorkforcePlanResult) => {
    if (!isPlanned(next)) return false;
    setResult(next);
    setStale(false);
    setRuns(initialRuns(next.steps));
    return true;
  }, []);

  // The plan the model is writing; aborting it lets the kernel stop the
  // plan instead of refusing the next one with `workforce.plan_running`.
  const pending = useRef<{ controller: AbortController; back: WorkforcePhase }>(
    null,
  );
  useEffect(() => () => pending.current?.controller.abort(), []);

  /** `true` when a plan came back; `false` also when it was cancelled. */
  const generate = async (prompt: string): Promise<boolean> => {
    pending.current?.controller.abort();
    const back = result ? "preview" : "idle";
    const controller = new AbortController();
    pending.current = { controller, back };
    setError(null);
    setPhase("thinking");
    const planned = await generateWorkforcePlan(
      prompt,
      result?.plan,
      controller.signal,
    )
      .then((next) => {
        if (controller.signal.aborted) return false;
        const shown = show(next);
        setPhase(shown ? "preview" : back);
        return shown;
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return false;
        setError(cause);
        setPhase(back);
        return false;
      });
    if (pending.current?.controller === controller) pending.current = null;
    return planned;
  };

  /** Stop the plan the model is writing; the view goes back to where it was. */
  const cancelGenerate = () => {
    const current = pending.current;
    if (!current) return;
    pending.current = null;
    current.controller.abort();
    setPhase(current.back);
  };

  const recompile = async (plan: WorkforcePlan) => {
    setError(null);
    setChecking(true);
    const planned = await compileWorkforcePlan(plan)
      .then((next) => {
        const shown = show(next);
        if (shown) setStale(false);
        return shown;
      })
      .catch((cause: unknown) => {
        setError(cause);
        return false;
      });
    setChecking(false);
    return planned;
  };

  /** An edit shows at once; the kernel then says what it means. */
  const edit = async (plan: WorkforcePlan) => {
    if (!result) return;
    setResult({ ...result, plan });
    setStale(true);
    await recompile(plan);
  };

  const apply = async () => {
    if (!result || stale) return;
    setError(null);
    setPhase("applying");
    let current = initialRuns(result.steps);
    setRuns(current);
    for (const { step, state } of current) {
      if (state !== "pending") continue;
      current = withRunState(current, step.id, "running");
      setRuns(current);
      const outcome = await options
        .guard(options.agentName(step.agent), (confirm) =>
          runWorkforceStep(step, confirm).then(() => true),
        )
        .then((ran) => (ran ? null : options.declinedText))
        .catch((cause: unknown) => options.errorText(cause));
      current = withRunState(
        current,
        step.id,
        outcome === null ? "done" : "failed",
        outcome ?? undefined,
      );
      setRuns(current);
      if (outcome !== null) break;
    }
    setPhase("done");
    await options.onApplied().catch(() => undefined);
  };

  /** After a partial run: what the plan still needs, as a new preview. */
  const resume = async () => {
    if (result && (await recompile(result.plan))) setPhase("preview");
  };

  const discard = () => {
    pending.current?.controller.abort();
    pending.current = null;
    setResult(null);
    setStale(false);
    setRuns([]);
    setError(null);
    setPhase("idle");
  };

  /**
   * What the canvas draws as a draft. After a run the agents exist and the
   * canvas has read them again, so nothing is overlaid any more.
   */
  const drafts = useMemo(
    () =>
      result && phase !== "done" && phase !== "idle"
        ? planDrafts(result.plan, result.steps)
        : null,
    [result, phase],
  );

  return {
    phase,
    result,
    runs,
    error,
    checking,
    stale,
    drafts,
    generate,
    cancelGenerate,
    edit,
    apply,
    resume,
    discard,
  };
}

export type WorkforcePlanState = ReturnType<typeof useWorkforcePlan>;
