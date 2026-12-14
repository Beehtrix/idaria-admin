"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";

import { AgentDot, Icon, IconButton, Skeleton, Stack } from "@/components/ui";
import {
  CHAT_PATH,
  RequireChatSessions,
  useChatSessionsIfLive,
} from "@/features/workbench/chat-runtime";
import { ChatThread } from "@/features/workbench/chat-thread";
import { cn } from "@/lib/cn";

import type { DockChat, RunningChat } from "./canvas-chat-activity";
import { CATEGORY } from "./canvas-nodes";
import { useDockSessions } from "./use-chat-dock";

/** Height the dock takes from the canvas, open and folded to its title bars. */
export const DOCK_HEIGHT = { open: 400, folded: 40 } as const;
/** Space between the canvas and the dock. */
export const DOCK_GAP = 12;

function Loading() {
  return (
    <Stack gap={14}>
      <Skeleton height={14} width="40%" />
      <Skeleton height={12} width="72%" />
      <Skeleton height={12} width="60%" />
    </Stack>
  );
}

function DockWindow({
  chat,
  name,
  running,
  folded,
  onFold,
  onRestart,
  onClose,
}: {
  chat: DockChat;
  name: string;
  running: boolean;
  folded: boolean;
  onFold: () => void;
  onRestart: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("agent_canvas");
  const router = useRouter();
  const live = useChatSessionsIfLive();
  const { sessionId } = chat;
  return (
    <section
      aria-label={t("dock.window", { name })}
      className="flex min-h-0 max-w-560 min-w-320 flex-1 flex-col overflow-hidden rounded-panel border border-line-strong bg-surface shadow-lit"
    >
      <div
        className={cn(
          "flex h-38 shrink-0 items-center gap-4 pr-6 pl-12",
          !folded && "border-b border-b-line",
        )}
      >
        <button
          type="button"
          aria-expanded={!folded}
          title={t(folded ? "dock.unfold" : "dock.fold")}
          onClick={onFold}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-8 self-stretch text-left"
        >
          {running ? (
            <AgentDot size={18} />
          ) : (
            <Icon name="target" size={13} className={CATEGORY.agent.text} />
          )}
          <span className="overflow-hidden text-13 font-medium text-ellipsis whitespace-nowrap text-ink">
            {name}
          </span>
          <span className="overflow-hidden font-mono text-11 text-ellipsis whitespace-nowrap text-meta">
            {chat.agentSlug}
          </span>
          {running && (
            <span className="animate-halo text-11 font-medium text-ink">
              {t("node.working")}
            </span>
          )}
        </button>
        <IconButton
          size={26}
          icon="plus"
          label={t("dock.restart")}
          disabled={sessionId === null || running}
          onClick={onRestart}
        />
        <IconButton
          size={26}
          icon="external"
          label={t("dock.maximize")}
          disabled={sessionId === null}
          onClick={() => {
            if (sessionId === null) return;
            live?.setActive(sessionId);
            router.push(CHAT_PATH);
          }}
        />
        <IconButton
          size={26}
          icon={folded ? "chevron-right" : "chevron-down"}
          label={t(folded ? "dock.unfold" : "dock.fold")}
          onClick={onFold}
        />
        <IconButton
          size={26}
          icon="x"
          label={t("dock.close")}
          onClick={onClose}
        />
      </div>
      {/* Folded, the chat stays mounted: what was typed is kept. */}
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col gap-12 px-16 pt-12 pb-14",
          folded && "hidden",
        )}
      >
        <RequireChatSessions fallback={<Loading />}>
          {sessionId === null ? (
            <Loading />
          ) : (
            <ChatThread
              key={sessionId}
              compact
              sessionId={sessionId}
              agentSlug={chat.agentSlug}
            />
          )}
        </RequireChatSessions>
      </div>
    </section>
  );
}

/**
 * Test chats under the canvas, one window per orchestrator: writing here
 * shows on the drawing above where the message travels.
 */
export function CanvasChatDock({
  slugs,
  folded,
  agentName,
  onFold,
  onClose,
  onRunning,
}: {
  /** Orchestrators with a window, in the order they were opened. */
  slugs: readonly string[];
  folded: boolean;
  agentName: (slug: string) => string;
  onFold: () => void;
  onClose: (agentSlug: string) => void;
  /** Stable: told who is answering in a docked chat right now. */
  onRunning: (running: readonly RunningChat[]) => void;
}) {
  const t = useTranslations("agent_canvas");
  const { chats, running, restart, close } = useDockSessions(
    slugs,
    onRunning,
    onClose,
  );
  if (chats.length === 0) return null;
  return (
    <div
      role="region"
      aria-label={t("dock.label")}
      data-chat-dock
      style={{ height: folded ? DOCK_HEIGHT.folded : DOCK_HEIGHT.open }}
      // The chat bubble stands in the corner where the page is one column.
      className="flex gap-12 overflow-x-auto max-[1099px]:pr-64"
    >
      {chats.map((chat) => (
        <DockWindow
          key={chat.agentSlug}
          chat={chat}
          name={agentName(chat.agentSlug)}
          running={running.some((run) => run.agentSlug === chat.agentSlug)}
          folded={folded}
          onFold={onFold}
          onRestart={() => restart(chat.agentSlug)}
          onClose={() => close(chat.agentSlug)}
        />
      ))}
    </div>
  );
}
