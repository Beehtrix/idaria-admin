"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";

import { useChatSessionsCtx } from "@/lib/core/chat-sessions-context";
import {
  applyStreamEvent,
  type ChatStreamEvent,
} from "@/lib/core/chat-stream-events";
import { PROXY_UPSTREAM_FAILED_CODE } from "@/lib/core/proxy-error-code";
import {
  type ClaimedRequest,
  type StreamPhase,
  useStreamStore,
} from "@/lib/core/stream-store";

import type { ChatMessage, TurnError } from "./chat-model";
import { classifyStreamRefusal } from "./chat-send";
import {
  failureRecordText,
  type ResolvedTurnFailure,
  resolveRawFailure,
  resolveStreamFailure,
} from "./turn-failure";

type Deps = {
  t: ReturnType<typeof useTranslations>;
  sessions: ReturnType<typeof useChatSessionsCtx>;
  store: ReturnType<typeof useStreamStore>;
};
type DepsRef = { current: Deps };

/**
 * Headless owner of the fetch and the NDJSON loop. Mounted beside the session
 * provider, not in the page, so switching views does not end a turn.
 */
export function StreamRunner(): null {
  const t = useTranslations("workbench");
  const store = useStreamStore();
  const sessions = useChatSessionsCtx();
  const inFlight = useRef<Set<string>>(new Set());
  const deps = useRef<Deps>({ t, sessions, store });

  useEffect(() => {
    deps.current = { t, sessions, store };
  }, [t, sessions, store]);

  useEffect(() => {
    let cancelled = false;
    while (!cancelled) {
      const claim = store.claimRequest();
      if (!claim) break;
      const { sessionId } = claim.request;
      if (!inFlight.current.has(sessionId)) {
        inFlight.current.add(sessionId);
        void runTurn(claim, deps).finally(() =>
          inFlight.current.delete(sessionId),
        );
      }
    }
    return () => {
      cancelled = true;
    };
  }, [store, store.queueVersion]);

  return null;
}

function setTurnError(
  sessions: Deps["sessions"],
  sessionId: string,
  messageId: string,
  turnError: TurnError,
) {
  sessions.mutateById(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.id === messageId
        ? ({ ...message, turnError } as ChatMessage)
        : message,
    ),
  }));
}

/** Fields the fold in core does not know yet. */
function foldDoneExtras(
  deps: Deps,
  sessionId: string,
  messageId: string,
  event: Extract<ChatStreamEvent, { type: "done" }>,
) {
  const { captureDisclosure } = event as { captureDisclosure?: unknown };
  if (!captureDisclosure) return;
  deps.sessions.mutateById(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.id === messageId
        ? ({ ...message, captureDisclosure } as typeof message)
        : message,
    ),
  }));
}

/**
 * Applies an in-band or synthetic error, already resolved to its text and
 * kind. The support id is appended once, here. Returns the text for the
 * record.
 */
function applyError(
  deps: Deps,
  sessionId: string,
  messageId: string,
  failure: ResolvedTurnFailure,
  supportId: string | undefined,
): string {
  const { t, sessions } = deps;
  const clean = failure.text;
  const text = failureRecordText(failure, supportId, (id) =>
    t("error.support_ref", { id }),
  );
  applyStreamEvent(sessions, sessionId, messageId, {
    type: "error",
    message: text,
  });
  setTurnError(sessions, sessionId, messageId, {
    kind: failure.kind,
    text,
    ...(supportId ? { supportId } : {}),
  });
  return clean;
}

function patchFor(event: ChatStreamEvent): {
  phase?: StreamPhase;
  toolName?: string;
} | null {
  switch (event.type) {
    case "text_delta":
      return { phase: "streaming" };
    case "tool_use":
      return { phase: "tool_running", toolName: event.name };
    case "tool_result":
      return { phase: "thinking", toolName: undefined };
    case "iteration_start":
      return { phase: "thinking" };
    case "heartbeat":
      if (!event.phase) return null;
      return {
        phase: event.phase === "idle" ? "streaming" : event.phase,
      };
    default:
      return null;
  }
}

/** Reads a non-streaming answer: the 503s and proxy failures. Exported for tests. */
export async function failedResponseText(
  res: Response,
  sessionId: string,
  deps: Pick<Deps, "t" | "store">,
): Promise<string> {
  const { t, store } = deps;
  const contentType = res.headers.get("content-type") ?? "";
  const body = await res.text().catch(() => "");
  const start = body.trimStart().toLowerCase();
  if (start.startsWith("<!doctype") || start.startsWith("<html")) {
    return res.status === 500
      ? t("error.upstream_page")
      : t("error.proxy", { status: res.status });
  }
  if (contentType.includes("text/html")) {
    return t("error.proxy", { status: res.status });
  }
  if (!contentType.includes("application/json")) {
    return body || t("error.proxy", { status: res.status });
  }
  let parsed: Parameters<typeof classifyStreamRefusal>[1] = {};
  try {
    parsed = JSON.parse(body) as typeof parsed;
  } catch {
    return body || t("error.proxy", { status: res.status });
  }
  // idaria-admin#73 — the proxy's own envelope: show the localized proxy
  // text (with its "check the middleware logs" hint), not its English message.
  if ((parsed as { code?: unknown }).code === PROXY_UPSTREAM_FAILED_CODE) {
    return t("error.proxy", { status: res.status });
  }
  const refusal = classifyStreamRefusal(res.status, parsed);
  switch (refusal.kind) {
    case "unavailable":
      store.patch(sessionId, {
        agentUnavailableSlug: refusal.slug,
        agentUnavailableReason: refusal.reason,
      });
      return t("error.agent_unavailable");
    case "no_agents":
      store.patch(sessionId, {
        agentUnavailableSlug: "",
        agentUnavailableReason: "no_agents_active",
      });
      return t("error.no_agents_active");
    case "unknown_attachment":
      return t("upload.error.unknown_attachment");
    case "message":
      return refusal.text ?? t("error.proxy", { status: res.status });
  }
}

function parseLine(line: string): ChatStreamEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as ChatStreamEvent;
  } catch {
    return null;
  }
}

async function readEvents(
  res: Response & { body: ReadableStream<Uint8Array> },
  onEvent: (event: ChatStreamEvent) => void,
) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const event = parseLine(line);
      if (event) onEvent(event);
    }
  }
  const tail = parseLine(buffer);
  if (tail) onEvent(tail);
}

function finalize(deps: Deps, sessionId: string, messageId: string) {
  deps.sessions.mutateById(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.id === messageId && message.streaming
        ? { ...message, streaming: false, finishedAt: Date.now() }
        : message,
    ),
    updatedAt: Date.now(),
  }));
}

/**
 * After a stopped `done` the turn has its result; the browser's later abort of
 * a stream that stayed open only cleans up the connection and is no failure.
 */
export function isCleanupAfterStoppedDone(
  error: unknown,
  stoppedDone: boolean,
): boolean {
  return stoppedDone && (error as Error | undefined)?.name === "AbortError";
}

async function runTurn(claim: ClaimedRequest, deps: DepsRef): Promise<void> {
  const { request, signal } = claim;
  const { sessionId, pendingMessageId: messageId } = request;
  let inbandError: string | null = null;
  let stoppedDone = false;
  let tokensIn = 0;
  let tokensOut = 0;
  let cacheTokens = 0;

  const onEvent = (event: ChatStreamEvent) => {
    const current = deps.current;
    if (event.type === "error") {
      inbandError = applyError(
        current,
        sessionId,
        messageId,
        resolveStreamFailure(event, current.t),
        event.correlationId || undefined,
      );
      return;
    }
    applyStreamEvent(current.sessions, sessionId, messageId, event);
    if (event.type === "done") {
      foldDoneExtras(current, sessionId, messageId, event);
      if (event.stopped === true) stoppedDone = true;
    }
    if (event.type === "iteration_usage") {
      tokensIn += event.inputTokens;
      tokensOut += event.outputTokens;
      cacheTokens += event.cacheReadInputTokens;
      current.store.patch(sessionId, { tokensIn, tokensOut, cacheTokens });
    }
    const patch = patchFor(event);
    if (patch) current.store.patch(sessionId, patch);
  };

  await fetch("/bot-api/chat/stream", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: request.message,
      sessionId,
      ...(request.agentSlug ? { agentSlug: request.agentSlug } : {}),
      ...(request.answerVerbosity
        ? { answerVerbosity: request.answerVerbosity }
        : {}),
      ...(request.attachments && request.attachments.length > 0
        ? { attachments: request.attachments }
        : {}),
    }),
    signal,
  })
    .then(async (res) => {
      if (!res.ok || !res.body) {
        const text = await failedResponseText(res, sessionId, deps.current);
        const clean = applyError(
          deps.current,
          sessionId,
          messageId,
          resolveRawFailure(text, deps.current.t),
          undefined,
        );
        deps.current.store.finish(sessionId, "error", clean);
        return;
      }
      await readEvents(
        res as Response & { body: ReadableStream<Uint8Array> },
        onEvent,
      );
      if (inbandError !== null) {
        deps.current.store.finish(sessionId, "error", inbandError);
      } else {
        deps.current.store.finish(sessionId, "done");
      }
      return;
    })
    .catch((error: unknown) => {
      const current = deps.current;
      if (isCleanupAfterStoppedDone(error, stoppedDone)) {
        current.store.finish(sessionId, "done");
        return;
      }
      if ((error as Error).name === "AbortError") {
        applyError(
          current,
          sessionId,
          messageId,
          { text: current.t("error.aborted"), kind: "aborted" },
          undefined,
        );
        current.store.finish(sessionId, "aborted");
        return;
      }
      const raw = error instanceof Error ? error.message : String(error);
      const clean = applyError(
        current,
        sessionId,
        messageId,
        resolveRawFailure(raw, current.t),
        undefined,
      );
      current.store.finish(sessionId, "error", clean);
    });

  finalize(deps.current, sessionId, messageId);
  deps.current.sessions.persistById(sessionId);
}
