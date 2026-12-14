"use client";

import { useEffect, useRef } from "react";

import type { SpecBusEvent } from "@/lib/core/builder-types";

export type BusStatus = "open" | "closed" | "error";

/** The server sends named events; each name needs its own listener. */
const EVENT_NAMES: readonly SpecBusEvent["type"][] = [
  "spec_patch",
  "slot_patch",
  "lint_result",
  "build_status",
  "agent_stuck",
  "runtime_smoke_status",
  "auto_fix_status",
  "clarifying_question_required",
  "clarifying_question_resolved",
  "issue_report_pending",
];

export function useSpecEvents(
  draftId: string,
  handler: (event: SpecBusEvent) => void,
  onStatus: (status: BusStatus) => void,
) {
  const handlerRef = useRef(handler);
  const statusRef = useRef(onStatus);

  useEffect(() => {
    handlerRef.current = handler;
    statusRef.current = onStatus;
  });

  useEffect(() => {
    if (typeof EventSource === "undefined") return undefined;
    const source = new EventSource(
      `/bot-api/v1/builder/drafts/${encodeURIComponent(draftId)}/events`,
      { withCredentials: true },
    );
    const onOpen = () => statusRef.current("open");
    const onError = () =>
      statusRef.current(
        source.readyState === EventSource.CLOSED ? "closed" : "error",
      );
    const onEvent = (event: Event) => {
      const { data } = event as MessageEvent<string>;
      const parsed = safeParse(data);
      if (parsed) handlerRef.current(parsed);
    };
    source.addEventListener("open", onOpen);
    source.addEventListener("error", onError);
    EVENT_NAMES.forEach((name) => source.addEventListener(name, onEvent));
    return () => {
      source.close();
      statusRef.current("closed");
    };
  }, [draftId]);
}

function safeParse(data: string): SpecBusEvent | null {
  try {
    return JSON.parse(data) as SpecBusEvent;
  } catch {
    return null;
  }
}
