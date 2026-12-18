"use client";

import { useTranslations } from "next-intl";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";

import { InlineNotice, Skeleton } from "@/components/ui";
import {
  dismissSeenTurns,
  isStreamActive,
  useStreamStore,
} from "@/lib/core/stream-store";

import { RequireChatSessions, useLiveChatSessions } from "./chat-runtime";
import { ChatThread } from "./chat-thread";
import { InsightPanel } from "./insight-panel";
import { SessionList } from "./session-list";

const BOTTOM_GAP = 12;
const MIN_PANEL_HEIGHT = 560;

/**
 * The panel fills what the viewport leaves below the shell's notices, so the
 * composer stays in view. Below that height the page scrolls.
 */
function usePanelHeight(panelRef: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const main = panel?.closest("main");
    if (!panel || !main) return undefined;
    const measure = () => {
      // Offsets, not rects: the page may still be flying in, 14 px lower.
      let top = main.getBoundingClientRect().top;
      for (
        let node: HTMLElement | null = panel;
        node && node !== main;
        node = node.offsetParent as HTMLElement | null
      ) {
        top += node.offsetTop;
      }
      const height = window.innerHeight - top - BOTTOM_GAP;
      panel.style.setProperty(
        "--chat-height",
        `${Math.max(MIN_PANEL_HEIGHT, height)}px`,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    Array.from(main.children).forEach((child) => observer.observe(child));
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [panelRef]);
}

/** The full chat page; the sessions start with it (`ChatRuntime`). */
export function ChatScreen() {
  return (
    <RequireChatSessions fallback={<Skeleton height={860} />}>
      <LiveChatScreen />
    </RequireChatSessions>
  );
}

function LiveChatScreen() {
  const t = useTranslations("workbench");
  const chat = useLiveChatSessions();
  const store = useStreamStore();
  const [deleteFailed, setDeleteFailed] = useState(false);
  const {
    sessions,
    activeId,
    activeSession,
    hydrating,
    createSession,
    deleteSession,
    renameSession,
    setActive,
  } = chat;
  const panelRef = useRef<HTMLDivElement>(null);
  usePanelHeight(panelRef);
  const sending = isStreamActive(store.get(activeId));

  const select = (id: string) => {
    dismissSeenTurns(store, activeId, id);
    setActive(id);
  };

  const create = () => {
    dismissSeenTurns(store, activeId);
    createSession();
  };

  const remove = async (id: string) => {
    const outcome = await deleteSession(id);
    if (outcome === "failed") {
      setDeleteFailed(true);
      return;
    }
    setDeleteFailed(false);
    store.dismiss(id);
  };

  return (
    // The board frames this screen tighter than the other pages of the shell.
    <div className="flex flex-col gap-24 min-[820px]:-mt-22 min-[820px]:-mr-30 min-[820px]:-mb-54 min-[820px]:-ml-16">
      {deleteFailed && (
        <InlineNotice
          tone="warn"
          title={t("session.delete_failed_title")}
          onDismiss={() => setDeleteFailed(false)}
        >
          {t("session.delete_failed_body")}
        </InlineNotice>
      )}
      <div
        ref={panelRef}
        className="glass box-content flex min-h-560 flex-wrap overflow-hidden rounded-panel border border-line xl:h-[var(--chat-height,calc(100dvh-42px))] xl:flex-nowrap"
      >
        <SessionList
          sessions={sessions}
          activeId={activeId}
          hydrating={hydrating}
          onSelect={select}
          onCreate={create}
          onDelete={remove}
          onRename={(id, title) => void renameSession(id, title)}
        />
        <section className="box-content flex h-[calc(var(--chat-height,calc(100dvh-42px))-40px)] min-w-0 flex-[1_1_420px] flex-col gap-18 px-28 py-20 xl:h-auto">
          <ChatThread />
        </section>
        <InsightPanel session={activeSession} running={sending} />
      </div>
    </div>
  );
}
