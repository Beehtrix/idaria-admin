"use client";

import { useEffect, useMemo, useState } from "react";

import { callJson, getExecutionOverview } from "@/lib/core/agents";

import {
  activitiesOf,
  type CanvasActivity,
  type LiveTurnsDto,
  type RunningRoutine,
  turnActivitiesOf,
} from "./canvas-activity";

const POLL_MS = 5000;
/** Turns are short: asked more often than what runs for minutes. */
const TURN_POLL_MS = 1000;

/** Asks again on a fixed beat while the page is visible. */
function usePolled<T>(read: () => Promise<T>, everyMs: number, initial: T): T {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      const next = await read();
      if (alive) setValue(next);
    };
    void tick();
    const timer = window.setInterval(() => void tick(), everyMs);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
    // `read` is a module-level function at every call site.
  }, [read, everyMs]);
  return value;
}

type Read = { activities: CanvasActivity[]; available: boolean };

const NOTHING: Read = { activities: [], available: true };

/** An instance older than the route answers 404: no turns, said as such. */
async function readTurns(): Promise<Read> {
  const turns = await callJson<LiveTurnsDto>("/v1/admin/turns").catch(
    () => undefined,
  );
  return {
    activities: turnActivitiesOf(turns),
    available: turns !== undefined,
  };
}

async function readLongRunning(): Promise<Read> {
  const [execution, routines] = await Promise.all([
    getExecutionOverview().catch(() => undefined),
    listRunningRoutines().catch(() => undefined),
  ]);
  return {
    activities: activitiesOf(execution, routines ?? []),
    available: execution !== undefined || routines !== undefined,
  };
}

async function listRunningRoutines(): Promise<RunningRoutine[]> {
  const { routines } = await callJson<{
    routines?: Array<{
      id?: unknown;
      running?: unknown;
      agentSlug?: unknown;
      channel?: unknown;
    }>;
  }>("/v1/routines");
  return (routines ?? []).flatMap((routine) =>
    typeof routine.id === "string" && routine.running === true
      ? [
          {
            id: routine.id,
            agentSlug:
              typeof routine.agentSlug === "string" ? routine.agentSlug : null,
            channel:
              typeof routine.channel === "string" ? routine.channel : null,
          },
        ]
      : [],
  );
}

/**
 * What runs now, asked again every few seconds while the page is visible.
 * Quiet on purpose: a failed read shows nothing running and says so through
 * `available`, it never raises the page's loading or error state.
 */
export function useCanvasActivity(): {
  activities: CanvasActivity[];
  /** `false` = the instance did not answer; nothing is known. */
  available: boolean;
  /** `false` = the instance lists no turns (older kernel, or no answer). */
  turnsAvailable: boolean;
} {
  const turns = usePolled(readTurns, TURN_POLL_MS, NOTHING);
  const longRunning = usePolled(readLongRunning, POLL_MS, NOTHING);
  return useMemo(
    () => ({
      activities: [...turns.activities, ...longRunning.activities],
      available: turns.available || longRunning.available,
      turnsAvailable: turns.available,
    }),
    [turns, longRunning],
  );
}
