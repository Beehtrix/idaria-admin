"use client";

import { useTranslations } from "next-intl";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";

import {
  Button,
  Cone,
  ConfirmAction,
  Hint,
  Skeleton,
  Stack,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import type { AnswerVerbosity } from "@/lib/core/agent-identity";
import { fetchAvailableAgents } from "@/lib/core/available-agents";
import { hasNoTurns } from "@/lib/core/chat-proactive-merge";
import {
  type Message,
  newSessionId,
  stripStaleInteractives,
  type UseChatSessionsResult,
} from "@/lib/core/chat-sessions";
import type { UploadedFile } from "@/lib/core/chat-uploads";
import { isStreamActive, useStreamStore } from "@/lib/core/stream-store";
import { useComposerUploads } from "@/lib/core/use-composer-uploads";
import { useStickToBottom } from "@/lib/core/use-stick-to-bottom";
import { useResource } from "@/lib/use-resource";

import { AgentRecovery, NoAgentRunning } from "./agent-recovery";
import { AssistantMessage } from "./assistant-message";
import { fetchSessionSnapshot } from "./chat-api";
import { ChatHeader } from "./chat-header";
import {
  type ChatMessage,
  isMcpInputReply,
  resizableQuestionFor,
} from "./chat-model";
import { useLiveChatSessions } from "./chat-runtime";
import {
  attachmentRefsOf,
  firstTurnSlug,
  messageUploadsOf,
  pinnedSlugOf,
  titleAfterSend,
} from "./chat-send";
import { stopTurn } from "./chat-stop";
import { ColleagueMessage } from "./colleague-message";
import { Composer, type ResetResult } from "./composer";
import { SentUploads } from "./composer-uploads";
import { useSessionTitle } from "./session-list";
import { ResetSessionBody } from "./session-routines";

function UserMessage({ message }: { message: Message }) {
  const t = useTranslations("workbench");
  const uploads = message.uploads ?? [];
  return (
    <div className="flex max-w-[70%] flex-col items-end gap-6 self-end">
      {uploads.length > 0 && <SentUploads uploads={uploads} />}
      {message.content !== "" && (
        <div className="rounded-12 border border-line bg-lit px-14 py-10 text-15 wrap-anywhere whitespace-pre-wrap text-ink">
          {/* Transcripts from before #1953 hold the envelope itself. */}
          {isMcpInputReply(message.content)
            ? t("mcp_input.sent")
            : message.content}
        </div>
      )}
    </div>
  );
}

type SendOptions = {
  answerVerbosity?: AnswerVerbosity;
  /** #1953 — shown and stored instead of `text` (an MCP reply's values). */
  displayText?: string;
  files?: readonly UploadedFile[];
};

function EmptyChat({ hydrating }: { hydrating: boolean }) {
  const t = useTranslations("workbench");
  if (hydrating) {
    return (
      <Stack gap={14}>
        <Skeleton height={14} width="40%" />
        <Skeleton height={12} width="72%" />
        <Skeleton height={12} width="60%" />
      </Stack>
    );
  }
  return (
    <div className="relative flex min-h-0 flex-1 items-center justify-center">
      <Cone variant="panel" />
      <div className="relative flex max-w-[64ch] flex-col items-center gap-6 text-center">
        <span className="text-16 leading-[1.65] font-light text-ink">
          {t("empty.title")}
        </span>
        <Hint>{t("empty.hint")}</Hint>
      </div>
    </div>
  );
}

function ResetControl({
  start,
  canReset,
  onEmpty,
  shortcut,
}: {
  start: () => void;
  canReset: boolean;
  onEmpty: () => void;
  /** ⌘⇧K resets this chat: only where one chat is on the page. */
  shortcut: boolean;
}) {
  const t = useTranslations("workbench");
  const request = useCallback(() => {
    if (canReset) start();
    else onEmpty();
  }, [canReset, onEmpty, start]);

  useEffect(() => {
    if (!shortcut) return undefined;
    const onKey = (event: KeyboardEvent) => {
      const combo = (event.metaKey || event.ctrlKey) && event.shiftKey;
      if (!combo || event.key.toLowerCase() !== "k") return;
      // Capture phase: the shell's ⌘K palette must not open on ⌘⇧K as well.
      event.preventDefault();
      event.stopPropagation();
      request();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [request, shortcut]);

  return (
    <button
      type="button"
      onClick={request}
      className="cursor-pointer border-0 bg-transparent p-0 text-12 text-meta hover:text-ink"
    >
      {t(shortcut ? "composer.reset" : "composer.reset_plain")}
    </button>
  );
}

/**
 * A chat with turns whose pin the browser does not know (a reload keeps the
 * local copy, which never carries the server's snapshot) reads it once.
 */
function usePinnedSnapshot(
  sessionId: string,
  enabled: boolean,
  mutateById: UseChatSessionsResult["mutateById"],
) {
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled || !sessionId || asked.current.has(sessionId)) return;
    asked.current.add(sessionId);
    void fetchSessionSnapshot(sessionId)
      .then((snapshot) => {
        if (!snapshot) return;
        mutateById(sessionId, (session) =>
          session.snapshot ? session : { ...session, snapshot },
        );
      })
      .catch(() => {
        // The header keeps saying the pin is not known (that is the visible
        // error state); the next answer names it, a later visit asks again.
        asked.current.delete(sessionId);
      });
  }, [enabled, sessionId, mutateById]);
}

/**
 * The chat itself: header, messages, composer. The full page frames it
 * with sessions and insights, the popover shows it alone. With `sessionId` it
 * shows that chat instead of the active one, so several stand side by side;
 * the frame around it then names the agent, and no header is drawn.
 */
export function ChatThread({
  compact = false,
  sessionId,
  agentSlug,
}: {
  compact?: boolean;
  /** A fixed chat instead of the active one. */
  sessionId?: string;
  /** Who a fixed chat without turns addresses. */
  agentSlug?: string;
}) {
  const t = useTranslations("workbench");
  const sessionTitle = useSessionTitle();
  const chat = useLiveChatSessions();
  const store = useStreamStore();
  const agents = useResource(
    () => fetchAvailableAgents({ channel: "web" }),
    [],
  );
  const fixed = sessionId !== undefined;
  const fixedSession = fixed
    ? chat.sessions.find((session) => session.id === sessionId)
    : undefined;
  const activeSession = fixedSession ?? chat.activeSession;
  const activeId = activeSession.id;
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const {
    hydrating,
    deleteSession,
    deletedPendingFiles,
    dismissDeletedPendingFiles,
    clearMessages,
    mutateById,
    refreshProactive,
  } = chat;
  // `?agent=` names who a fresh chat addresses (a test chat from the canvas).
  const [asked] = useState(() =>
    fixed || typeof window === "undefined"
      ? undefined
      : (new URLSearchParams(window.location.search).get("agent") ?? undefined),
  );
  const [selectedSlug, setSelectedSlug] = useState<string | undefined>(
    agentSlug ?? asked,
  );
  // The pick only counts in a chat without turns: open one if needed.
  const freshened = useRef(false);
  useEffect(() => {
    if (!asked || chat.hydrating || freshened.current) return;
    freshened.current = true;
    if (!hasNoTurns(chat.activeSession.messages)) chat.createSession();
  }, [asked, chat]);
  // #2336 — the composer's files, bound to the chat they were attached in.
  const uploads = useComposerUploads(activeId);
  const [resetResult, setResetResult] = useState<ResetResult | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { messages } = activeSession;
  const { isAtBottom, scrollToBottom } = useStickToBottom(scrollRef, [
    messages,
  ]);

  const record = store.get(activeId);
  const sending = isStreamActive(record);
  const noTurns = hasNoTurns(messages);
  const selected = firstTurnSlug(
    selectedSlug,
    agents.data?.defaultSlug,
    agents.data?.agents ?? [],
  );
  // Where the pin was dropped (recovery), answers before it no longer count.
  const [unpinnedAt, setUnpinnedAt] = useState<Record<string, number>>({});
  const pinned = noTurns
    ? undefined
    : pinnedSlugOf(activeSession, unpinnedAt[activeId]);
  usePinnedSnapshot(
    activeId,
    !hydrating && !noTurns && !pinned && unpinnedAt[activeId] === undefined,
    mutateById,
  );

  // A routine created from a chat delivers into it on the server.
  useEffect(() => {
    if (!hydrating && activeId) refreshProactive(activeId);
  }, [hydrating, activeId, refreshProactive]);

  const send = useCallback(
    (text: string, options: SendOptions = {}): boolean => {
      const files = options.files ?? [];
      if (hydrating || (!text && files.length === 0)) return false;
      const now = Date.now();
      const pendingId = newSessionId();
      const shown = options.displayText ?? text;
      const started = store.startTurn({
        sessionId: activeId,
        pendingMessageId: pendingId,
        message: text,
        ...(noTurns && selected ? { agentSlug: selected } : {}),
        ...(options.answerVerbosity
          ? { answerVerbosity: options.answerVerbosity }
          : {}),
        ...(files.length > 0 ? { attachments: attachmentRefsOf(files) } : {}),
      });
      if (!started) return false;
      mutateById(activeId, (session) => ({
        ...session,
        title: titleAfterSend(session, shown, files),
        messages: [
          ...stripStaleInteractives(session.messages),
          {
            id: newSessionId(),
            role: "user",
            content: shown,
            ...(files.length > 0 ? { uploads: messageUploadsOf(files) } : {}),
            startedAt: now,
            finishedAt: now,
          },
          {
            id: pendingId,
            role: "assistant",
            content: "",
            tools: [],
            startedAt: now,
            streaming: true,
          },
        ],
        updatedAt: now,
      }));
      scrollToBottom();
      return true;
    },
    [activeId, hydrating, mutateById, noTurns, scrollToBottom, selected, store],
  );

  const stop = useCallback(
    () => void stopTurn(activeId, store.get(activeId)?.startedAt, store.abort),
    [activeId, store],
  );
  const choose = useCallback(
    (value: string, displayText?: string) =>
      void send(value, displayText === undefined ? {} : { displayText }),
    [send],
  );
  const sendTyped = useCallback(
    (text: string, files: UploadedFile[]) => send(text, { files }),
    [send],
  );

  const discardAutoPromoted = useCallback(
    (messageId: string) => {
      mutateById(activeId, (session) => ({
        ...session,
        messages: session.messages.map((message) => {
          if (message.id !== messageId) return message;
          const { autoPromotedMkId: _dropped, ...rest } = message;
          return rest;
        }),
        updatedAt: Date.now(),
      }));
    },
    [activeId, mutateById],
  );

  const remove = async (id: string): Promise<boolean> => {
    const outcome = await deleteSession(id);
    if (outcome === "failed") {
      setResetResult("delete_failed");
      return false;
    }
    store.dismiss(id);
    return true;
  };

  const reset = async () => {
    store.abort(activeId);
    const outcome = await clearMessages(activeId);
    setResetResult(outcome === "not_loaded" ? "empty" : outcome);
  };

  const clearResetResult = useCallback(() => setResetResult(null), []);
  const noteEmpty = useCallback(() => setResetResult("empty"), []);

  const recovered = () => {
    // The pick belonged to the dead pin (#2314).
    setSelectedSlug(undefined);
    setUnpinnedAt((current) => ({ ...current, [activeId]: Date.now() }));
    store.patch(activeId, {
      agentUnavailableSlug: undefined,
      agentUnavailableReason: undefined,
    });
    mutateById(activeId, (session) => {
      const { snapshot: _dropped, ...rest } = session;
      return rest;
    });
  };

  const addressed = noTurns ? selected : pinned;
  const agentName =
    agents.data?.agents.find((agent) => agent.slug === addressed)?.name ??
    addressed ??
    t("composer.default_agent");
  const noAgentRunning = record?.agentUnavailableReason === "no_agents_active";
  const unavailableReason = record?.agentUnavailableReason;
  const unavailable =
    unavailableReason === "agent_unavailable" ||
    unavailableReason === "agent_deleted"
      ? (record?.agentUnavailableSlug ?? "")
      : undefined;

  // A fixed chat that is gone (deleted elsewhere) shows nothing of another.
  if (fixed && !fixedSession) return null;

  return (
    <>
      {!fixed && (
        <ChatHeader
          compact={compact}
          title={sessionTitle(activeSession.title)}
          pinned={pinned}
          bound={!noTurns}
          agents={agents}
          selected={selected}
          onSelect={setSelectedSlug}
        />
      )}
      {noAgentRunning && <NoAgentRunning />}
      {unavailable !== undefined && (
        <AgentRecovery
          sessionId={activeId}
          slug={unavailable}
          replaced={unavailableReason === "agent_deleted"}
          onRecovered={recovered}
          onDelete={async () => {
            const deletingId = activeId;
            const deleted = await remove(deletingId);
            if (deleted && activeIdRef.current === deletingId) {
              setSelectedSlug(undefined);
            }
            return deleted;
          }}
        />
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          className={cn(
            "flex min-h-0 flex-1 flex-col gap-18 overflow-y-auto",
            compact ? "-mx-16 px-16" : "-mx-28 px-28",
          )}
        >
          {messages.length === 0 && <EmptyChat hydrating={hydrating} />}
          {messages.map((message, index) => {
            if (message.role === "user") {
              return <UserMessage key={message.id} message={message} />;
            }
            return (
              <Fragment key={message.id}>
                {message.contributions?.map((contribution) => (
                  <ColleagueMessage
                    key={contribution.id}
                    contribution={contribution}
                  />
                ))}
                {/* #1896 — a deliberate NO_REPLY turn leaves no bubble. */}
                {(message.silent !== true || message.content !== "") && (
                  <AssistantMessage
                    message={message as ChatMessage}
                    disabled={sending || hydrating}
                    onChoose={choose}
                    onStop={stop}
                    onDiscardAutoPromoted={discardAutoPromoted}
                    onResize={
                      index === messages.length - 1 &&
                      resizableQuestionFor(messages, index) !== undefined
                        ? (level) => {
                            const question = resizableQuestionFor(
                              messages,
                              index,
                            );
                            if (question)
                              send(question, { answerVerbosity: level });
                          }
                        : undefined
                    }
                  />
                )}
              </Fragment>
            );
          })}
        </div>
        {!isAtBottom && (
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2">
            <Button size={32} iconRight="chevron-down" onClick={scrollToBottom}>
              {t("button.to_latest")}
            </Button>
          </div>
        )}
      </div>
      <Composer
        sessionId={activeId}
        agentName={agentName}
        sending={sending}
        hydrating={hydrating}
        uploads={uploads}
        resetResult={resetResult}
        onResetNoteDone={clearResetResult}
        pendingFiles={fixed ? null : deletedPendingFiles}
        onPendingFilesNoteDone={dismissDeletedPendingFiles}
        onSend={sendTyped}
        onStop={stop}
        resetControl={
          <ConfirmAction
            level={1}
            tone="down"
            title={t("reset.title")}
            confirmLabel={t("reset.confirm")}
            onConfirm={reset}
            trigger={({ start }) => (
              <ResetControl
                start={start}
                canReset={!hydrating && messages.length > 0}
                onEmpty={noteEmpty}
                shortcut={!fixed}
              />
            )}
          >
            <ResetSessionBody sessionId={activeId} body={t("reset.body")} />
          </ConfirmAction>
        }
      />
    </>
  );
}
