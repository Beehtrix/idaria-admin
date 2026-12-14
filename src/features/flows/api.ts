import {
  ApiError,
  type ConductorAwait,
  listPendingAwaits,
} from "@/lib/core/api";

import { toLogin } from "../shared/to-login";

/** The server sends these two as well; the core type predates them. */
export type FlowAwait = ConductorAwait & {
  unreachable?: boolean;
  createdAt?: string;
};

export async function listFlowAwaits(): Promise<FlowAwait[]> {
  return listPendingAwaits().then((result) => result.awaits as FlowAwait[]);
}

/** `POST /:slug/status` answers 204, which the core helpers cannot read. */
export async function setWorkflowStatus(
  slug: string,
  status: "enabled" | "disabled",
): Promise<void> {
  const path = `/v1/admin/conductors/${encodeURIComponent(slug)}/status`;
  const res = await fetch(`/bot-api${path}`, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ status }),
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ApiError(res.status, `POST ${path} failed: ${res.status}`, text);
  }
}

export function apiCode(error: unknown): string | null {
  return error instanceof ApiError ? error.code : null;
}

/** The JSON error body, for `errors`, `missing` and similar lists. */
export function errorBody(error: unknown): Record<string, unknown> {
  if (!(error instanceof ApiError)) return {};
  const parsed = safeJson(error.body);
  return typeof parsed === "object" && parsed !== null
    ? (parsed as Record<string, unknown>)
    : {};
}

export function safeJson(text: string): unknown {
  // JSON.parse has no promise form; a parse failure is an expected input here.
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export type CodedMessage = { code: string; message: string };

export function codedErrors(error: unknown): CodedMessage[] {
  const list = errorBody(error)["errors"];
  if (!Array.isArray(list)) return [];
  return list.map((entry) => {
    const item = entry as Partial<CodedMessage>;
    return { code: item.code ?? "", message: item.message ?? "" };
  });
}

/** GET or POST against the administrator API for routes the core helpers lack. */
export async function conductorRequest<T>(
  path: string,
  method: "GET" | "POST",
): Promise<T> {
  const res = await fetch(`/bot-api${path}`, {
    method,
    headers: {
      accept: "application/json",
      ...(method === "POST" ? { "content-type": "application/json" } : {}),
    },
    body: method === "POST" ? "{}" : undefined,
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    toLogin(res.status);
    throw new ApiError(
      res.status,
      `${method} ${path} failed: ${res.status}`,
      text,
    );
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(
      res.status,
      `${method} ${path} answered no JSON`,
      text.slice(0, 500),
    );
  }
}

/** Page size of the items read: the kernel serves 200 by default, 500 at most. */
export const RUN_ITEMS_PAGE = 200;

export type RunItemsCursor = { cursor?: string };

/**
 * ADR 0417 — one page of a run's positions and messages. A kernel without
 * the route answers 404 for the path; that reads as "no typed results".
 */
export async function getRunItems(
  slug: string,
  runId: string,
  at: RunItemsCursor = {},
): Promise<unknown> {
  const query = new URLSearchParams({ limit: String(RUN_ITEMS_PAGE) });
  if (at.cursor) query.set("cursor", at.cursor);
  return conductorRequest<unknown>(
    `/v1/admin/conductors/${encodeURIComponent(slug)}/runs/${encodeURIComponent(runId)}/items?${query.toString()}`,
    "GET",
  ).catch((error: unknown) => {
    // Only a kernel without the route reads as „no typed results“; a 404 with
    // a code (run not found …) is an error to show.
    if (error instanceof ApiError && error.status === 404 && !error.code) {
      return { steps: [] };
    }
    throw error;
  });
}
