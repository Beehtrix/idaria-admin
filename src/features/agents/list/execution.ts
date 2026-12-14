import {
  type ExecutionOverviewDto,
  getExecutionOverview,
} from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

export const EMPTY_EXECUTION: ExecutionOverviewDto = {
  kill_switches: [],
  scopes: [],
  discussions: [],
  discussions_failed: false,
  reservations: [],
};

const NOTHING_TO_SHOW = new Set([404, 503]);

/**
 * `GET /v1/admin/execution`. A middleware without the endpoint (404) or
 * without a database (503) has nothing to show or stop: that reads as empty,
 * every other failure stays an error.
 */
export async function loadExecutionOverview(): Promise<ExecutionOverviewDto> {
  return getExecutionOverview().catch((cause: unknown) => {
    if (cause instanceof ApiError && NOTHING_TO_SHOW.has(cause.status)) {
      return EMPTY_EXECUTION;
    }
    throw cause;
  });
}

/** Nothing runs, nothing is stopped, nothing is held. */
export function isExecutionIdle(data: ExecutionOverviewDto): boolean {
  return (
    data.scopes.length === 0 &&
    data.kill_switches.length === 0 &&
    data.discussions.length === 0 &&
    !data.discussions_failed &&
    (data.reservations ?? []).length === 0
  );
}

export function isInstanceStopped(data: ExecutionOverviewDto): boolean {
  return data.kill_switches.some((entry) => entry.level === "instance");
}

/** Catalogue key of a scope kind (`follow_up` and the others as they are). */
export const SCOPE_KINDS = [
  "configuring",
  "active",
  "closing",
  "scheduling",
  "follow_up",
] as const;
