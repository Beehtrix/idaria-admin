import type { StatusTone } from "@/components/ui";
import { ApiError } from "@/lib/core/api";

/**
 * ADR-0420 — one decided request of the administrator direct-send log, as
 * `GET …/installed/:id/direct-sends` lists it. Carries no message text.
 */
export type DirectSendRecord = {
  id: string;
  agentSlug: string;
  channelType: string;
  personId: string;
  /** ISO instant the request was decided. */
  at: string;
  dryRun: boolean;
  outcome:
    | "delivered"
    | "would_deliver"
    | "deferred"
    | "refused"
    | "unreachable"
    | "sending";
  code?: string;
  messageId?: string;
  replayed?: true;
  correlation?: { runId?: string; stepId?: string; purpose?: string };
};

export type DirectSendPage = {
  sends: DirectSendRecord[];
  retention_days: number;
};

export const DIRECT_SENDS_PAGE = 50;

export async function listDirectSends(
  pluginId: string,
  before?: string,
): Promise<DirectSendPage> {
  const query = new URLSearchParams({ limit: String(DIRECT_SENDS_PAGE) });
  if (before) query.set("before", before);
  const path = `/v1/admin/runtime/installed/${encodeURIComponent(pluginId)}/direct-sends?${query.toString()}`;
  const response = await fetch(`/bot-api${path}`, {
    headers: { accept: "application/json" },
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new ApiError(
      response.status,
      `GET direct-sends failed: ${String(response.status)}`,
      body,
    );
  }
  return (await response.json()) as DirectSendPage;
}

/** Codes the UI names; anything else is shown as it came. */
export const KNOWN_SEND_CODES = new Set([
  "not_granted",
  "agent_not_allowed",
  "recipient_not_allowed",
  "no_identity",
  "in_model_turn",
  "invalid_request",
  "idempotency_conflict",
  "in_flight",
  "unavailable",
  "outside_window",
  "daily_limit",
  "daily_limit_total",
  "rate_limit",
  "person_not_found",
  "person_inactive",
  "user_not_found",
  "app_not_installed",
  "blocked",
  "channel_error",
  "outcome_unknown",
]);

/** Status colour of an outcome: only what reached nobody is a warning. */
export function outcomeTone(record: DirectSendRecord): StatusTone {
  switch (record.outcome) {
    case "delivered":
      return "ok";
    case "would_deliver":
    case "deferred":
    case "sending":
      return "neutral";
    case "refused":
    case "unreachable":
      return "warn";
  }
}

/** The instant to page on from: the oldest row shown. */
export function nextBefore(page: DirectSendPage): string | null {
  if (page.sends.length < DIRECT_SENDS_PAGE) return null;
  return page.sends.at(-1)?.at ?? null;
}
