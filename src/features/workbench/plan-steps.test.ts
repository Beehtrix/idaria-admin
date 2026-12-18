import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { PlanSnapshot } from "@/lib/core/chat-sessions";

import de from "../../../messages/de/workbench.json";
import en from "../../../messages/en/workbench.json";
import { planCounts } from "./plan-steps";

function plan(...statuses: string[]): PlanSnapshot {
  return {
    planExternalId: "plan-1",
    steps: statuses.map((status, order) => ({
      stepExternalId: `step-${order}`,
      order,
      goal: `Step ${order}`,
      status,
    })),
  };
}

const translators = {
  de: createTranslator({
    locale: "de",
    messages: { workbench: de },
    namespace: "workbench",
  }) as unknown as (key: string, values?: Record<string, number>) => string,
  en: createTranslator({
    locale: "en",
    messages: { workbench: en },
    namespace: "workbench",
  }) as unknown as (key: string, values?: Record<string, number>) => string,
};

describe("planCounts", () => {
  it("counts done, failed, skipped and all steps", () => {
    expect(planCounts(plan("done", "failed", "skipped", "skipped"))).toEqual({
      done: 1,
      failed: 1,
      skipped: 2,
      total: 4,
    });
  });

  it("names skipped steps in both counters", () => {
    const counts = planCounts(plan("done", "skipped", "skipped"));
    expect(translators.de("meta.plan", counts)).toBe(
      "Plan 1/3 · 2 übersprungen",
    );
    expect(translators.de("plan.counts", counts)).toBe(
      "1 von 3 erledigt, 2 übersprungen",
    );
    expect(translators.en("meta.plan", counts)).toBe("Plan 1/3 · 2 skipped");
    expect(translators.en("plan.counts", counts)).toBe(
      "1 of 3 done, 2 skipped",
    );
  });

  it("names failed steps before skipped ones", () => {
    const counts = planCounts(plan("failed", "skipped", "skipped", "skipped"));
    expect(translators.de("meta.plan", counts)).toBe(
      "Plan 0/4 · 1 fehlgeschlagen · 3 übersprungen",
    );
    expect(translators.de("plan.counts", counts)).toBe(
      "0 von 4 erledigt, 1 fehlgeschlagen, 3 übersprungen",
    );
    expect(translators.en("meta.plan", counts)).toBe(
      "Plan 0/4 · 1 failed · 3 skipped",
    );
    expect(translators.en("plan.counts", counts)).toBe(
      "0 of 4 done, 1 failed, 3 skipped",
    );
  });

  it("keeps the short counter while no step failed or was skipped", () => {
    const counts = planCounts(plan("done", "in_progress", "pending"));
    expect(translators.de("meta.plan", counts)).toBe("Plan 1/3");
    expect(translators.de("plan.counts", counts)).toBe("1 von 3 erledigt");
    expect(translators.en("meta.plan", counts)).toBe("Plan 1/3");
    expect(translators.en("plan.counts", counts)).toBe("1 of 3 done");
  });
});
