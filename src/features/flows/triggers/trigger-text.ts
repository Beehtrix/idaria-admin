import type { TriggerDto } from "@/lib/core/triggers";

/** The engine's step codes (`check:new_activity`, `deliver`, …) → `step.*` keys. */
const STEP_KEYS: Readonly<Record<string, string>> = {
  "check:new_activity": "new_activity",
  "check:context_live": "context_live",
  "check:data": "data_check",
  post: "post",
  deliver: "deliver",
  turn: "turn",
  batch: "batch",
};

const PAUSE_REASONS: ReadonlySet<string> = new Set([
  "breaker_failures",
  "breaker_ineffective",
  "budget",
  "owner",
  "admin",
]);

export function stepKey(step: string): string {
  return `step.${STEP_KEYS[step] ?? "other"}`;
}

export function pauseReasonKey(reason: string | undefined): string {
  return `pause_reason.${reason && PAUSE_REASONS.has(reason) ? reason : "other"}`;
}

export type ScheduleText =
  | { key: "schedule.event"; values: { event: string } }
  | { key: "schedule.cron"; values: { cron: string; timezone: string } }
  | { key: "schedule.every"; values: { minutes: number } }
  | { key: "schedule.at"; values: { at: string } }
  | null;

/** What starts the trigger; `at` is formatted by the caller. */
export function scheduleOf(
  trigger: TriggerDto,
  formatAt: (iso: string) => string,
): ScheduleText {
  if (trigger.event)
    return { key: "schedule.event", values: { event: trigger.event } };
  if (trigger.cron)
    return {
      key: "schedule.cron",
      values: { cron: trigger.cron, timezone: trigger.timezone ?? "UTC" },
    };
  if (trigger.everySeconds)
    return {
      key: "schedule.every",
      values: { minutes: Math.round(trigger.everySeconds / 60) },
    };
  if (trigger.at)
    return { key: "schedule.at", values: { at: formatAt(trigger.at) } };
  return null;
}
