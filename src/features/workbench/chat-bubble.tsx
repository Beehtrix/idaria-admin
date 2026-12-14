"use client";

import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { AgentDot, Icon, IconButton } from "@/components/ui";
import { useExitPresence } from "@/components/ui/use-exit-presence";
import {
  dismissSeenTurns,
  isStreamActive,
  useStreamStore,
} from "@/lib/core/stream-store";

import {
  CHAT_PATH,
  RequireChatSessions,
  useChatActivation,
  useChatSessionsIfLive,
  useLiveChatSessions,
} from "./chat-runtime";
import { ChatThread } from "./chat-thread";
/** Keep in step with `.chat-popover` in globals.css. */
const EXIT_MS = 180;

/**
 * The debug chat on every page. It shows the chat only; maximizing
 * opens the same session on the full page with sessions and insights.
 */
export function ChatBubble() {
  const t = useTranslations("workbench");
  const pathname = usePathname();
  const router = useRouter();
  const { activate } = useChatActivation();
  // Before the chat is opened there is no session, so nothing can run.
  const activeId = useChatSessionsIfLive()?.activeId ?? "";
  const store = useStreamStore();
  const [open, setOpen] = useState(false);
  const shown = useExitPresence(open, EXIT_MS);

  if (pathname.startsWith(CHAT_PATH)) return null;

  const running = activeId !== "" && isStreamActive(store.get(activeId));

  return (
    // The open phone navigation reaches the corner: its account button is there.
    <div className="pointer-events-none fixed right-24 bottom-24 z-40 flex flex-col items-end gap-12 max-[820px]:right-16 max-[820px]:bottom-16 max-[820px]:[body:has([data-nav-open])_&]:hidden">
      {shown && (
        <div
          role="dialog"
          aria-label={t("bubble.title")}
          data-closing={open ? undefined : ""}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
          className="chat-popover flex h-[min(680px,calc(100dvh-120px))] w-[min(460px,calc(100vw-32px))] flex-col overflow-hidden rounded-panel border border-line-strong bg-surface shadow-lit"
        >
          <div className="flex items-center gap-4 border-b border-b-line px-16 py-8">
            <span className="flex-1 text-13 font-medium text-meta">
              {t("bubble.title")}
            </span>
            <RequireChatSessions>
              <NewSessionButton />
            </RequireChatSessions>
            <IconButton
              icon="external"
              label={t("bubble.maximize")}
              onClick={() => {
                setOpen(false);
                router.push(CHAT_PATH);
              }}
            />
            <IconButton
              icon="x"
              label={t("button.close")}
              onClick={() => setOpen(false)}
            />
          </div>
          <section className="flex min-h-0 flex-1 flex-col gap-12 px-16 pt-12 pb-14">
            <RequireChatSessions>
              <ChatThread compact />
            </RequireChatSessions>
          </section>
        </div>
      )}
      <button
        type="button"
        aria-expanded={open}
        aria-label={t(open ? "bubble.close" : "bubble.open")}
        onClick={() => {
          // Opening the bubble is what starts the chat (sessions, deliveries).
          activate();
          setOpen((value) => !value);
        }}
        className="pointer-events-auto flex size-48 cursor-pointer items-center justify-center rounded-pill border border-line-strong bg-lit text-ink shadow-lit hover:border-ink"
      >
        {running ? <AgentDot size={22} /> : <Icon name="chat" size={20} />}
      </button>
    </div>
  );
}

function NewSessionButton() {
  const t = useTranslations("workbench");
  const store = useStreamStore();
  const { activeId, hydrating, createSession } = useLiveChatSessions();
  return (
    <IconButton
      icon="plus"
      label={t("session.new")}
      disabled={hydrating}
      onClick={() => {
        dismissSeenTurns(store, activeId);
        createSession();
      }}
    />
  );
}
