"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  AgentDot,
  ConfirmAction,
  IconButton,
  Menu,
  Skeleton,
  StatusSign,
  TextInput,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import type { ChatSession } from "@/lib/core/chat-sessions";
import {
  isStreamActive,
  type StreamRecord,
  useStreamRecord,
  useStreamStore,
} from "@/lib/core/stream-store";

import { DEFAULT_TITLE, RENAME_MAX_LENGTH } from "./chat-model";
import { DeleteSessionBody } from "./session-routines";

type BackgroundState = "running" | "done" | "failed" | null;

function backgroundState(
  active: boolean,
  record: StreamRecord | undefined,
): BackgroundState {
  if (active || !record) return null;
  if (isStreamActive(record)) return "running";
  if (record.phase === "error") return "failed";
  return record.phase === "done" ? "done" : null;
}

export function useSessionTitle() {
  const t = useTranslations("workbench");
  return (title: string) =>
    title === DEFAULT_TITLE ? t("session.default_title") : title;
}

/** Announcements the live region keeps; older ones were read already. */
const ANNOUNCEMENTS_KEPT = 10;

type Announcement = { seq: number; text: string };

/**
 * Tells screen readers what the markers show for background chats. Every
 * finished chat adds its own line: chats that finish in the same render (or
 * ended while the page was closed) are each announced.
 */
function BackgroundAnnouncer({
  sessions,
  activeId,
}: {
  sessions: readonly ChatSession[];
  activeId: string;
}) {
  const t = useTranslations("workbench");
  const title = useSessionTitle();
  const { records } = useStreamStore();
  const seen = useRef(new Map<string, string>());
  const seq = useRef(0);
  const [announcements, setAnnouncements] = useState<readonly Announcement[]>(
    [],
  );

  useEffect(() => {
    const added: Announcement[] = [];
    for (const [id, record] of records) {
      const unchanged = seen.current.get(id) === record.phase;
      seen.current.set(id, record.phase);
      const finished = record.phase === "done" || record.phase === "error";
      const session = sessions.find((entry) => entry.id === id);
      if (!unchanged && finished && id !== activeId && session) {
        const key = record.phase === "done" ? "ready" : "failed";
        seq.current += 1;
        added.push({
          seq: seq.current,
          text: t(`session.announce_${key}`, { title: title(session.title) }),
        });
      }
    }
    if (added.length === 0) return;
    queueMicrotask(() =>
      setAnnouncements((current) =>
        [...current, ...added].slice(-ANNOUNCEMENTS_KEPT),
      ),
    );
  }, [records, sessions, activeId, t, title]);

  return (
    <div role="status" aria-live="polite" className="sr-only">
      {announcements.map((entry) => (
        <span key={entry.seq} className="block">
          {entry.text}
        </span>
      ))}
    </div>
  );
}

function SessionMarker({ state }: { state: BackgroundState }) {
  const t = useTranslations("workbench");
  if (state === "running") return <AgentDot size={18} />;
  if (state === "done") {
    return (
      <span className="text-13 leading-[1.45] text-meta">
        {t("session.ready")}
      </span>
    );
  }
  if (state === "failed") {
    return (
      <span title={t("session.failed")}>
        <StatusSign tone="down" />
        <span className="sr-only">{t("session.failed")}</span>
      </span>
    );
  }
  return null;
}

function RenameField({
  session,
  onCommit,
  onCancel,
}: {
  session: ChatSession;
  onCommit: (title: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("workbench");
  const title = useSessionTitle();
  const [draft, setDraft] = useState(title(session.title));
  const inputRef = useRef<HTMLInputElement>(null);
  const settled = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const finish = (save: boolean) => {
    if (settled.current) return;
    settled.current = true;
    // An untouched field saves nothing: committing the shown "New chat"
    // would turn the default title into a name of its own.
    if (save && draft.trim() !== title(session.title)) onCommit(draft);
    else onCancel();
  };

  return (
    <TextInput
      ref={inputRef}
      className="min-w-0 flex-1"
      aria-label={t("session.rename")}
      maxLength={RENAME_MAX_LENGTH}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter") finish(true);
        if (event.key === "Escape") finish(false);
      }}
    />
  );
}

function SessionRow({
  session,
  active,
  canDelete,
  onSelect,
  onDelete,
  onRename,
}: {
  session: ChatSession;
  active: boolean;
  canDelete: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onRename: (title: string) => void;
}) {
  const t = useTranslations("workbench");
  const title = useSessionTitle();
  const record = useStreamRecord(session.id);
  const [editing, setEditing] = useState(false);
  const running = isStreamActive(record);

  return (
    <div
      className={cn(
        "group relative box-content flex h-40 shrink-0 items-center gap-8 rounded-menu border px-10 py-0",
        active
          ? "border-line bg-lit"
          : "border-transparent bg-transparent hover:bg-lit",
      )}
    >
      {editing ? (
        <RenameField
          session={session}
          onCommit={(next) => {
            setEditing(false);
            onRename(next);
          }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <button
          type="button"
          aria-current={active ? "true" : undefined}
          title={title(session.title)}
          onClick={onSelect}
          onDoubleClick={() => setEditing(true)}
          className={cn(
            "h-full min-w-0 flex-1 cursor-pointer overflow-hidden border-0 bg-transparent p-0 text-left text-14 text-ellipsis whitespace-nowrap",
            active ? "text-ink" : "text-text",
          )}
        >
          {title(session.title)}
        </button>
      )}
      {!editing && <SessionMarker state={backgroundState(active, record)} />}
      {!editing && (
        <ConfirmAction
          level={1}
          tone="down"
          title={t("session.delete_title")}
          confirmLabel={t("session.delete")}
          onConfirm={async () => onDelete()}
          trigger={({ start }) => (
            <div className="absolute top-3 right-3 rounded-menu bg-lit opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
              <Menu
                label={t("session.menu", { title: title(session.title) })}
                items={[
                  {
                    label: t("session.rename"),
                    onSelect: () => setEditing(true),
                  },
                  {
                    label: t("session.delete"),
                    danger: true,
                    disabled: !canDelete || (active && running),
                    onSelect: start,
                  },
                ]}
              />
            </div>
          )}
        >
          <DeleteSessionBody
            sessionId={session.id}
            body={t("session.delete_body", { title: title(session.title) })}
          />
        </ConfirmAction>
      )}
    </div>
  );
}

export function SessionList({
  sessions,
  activeId,
  hydrating,
  onSelect,
  onCreate,
  onDelete,
  onRename,
}: {
  sessions: readonly ChatSession[];
  activeId: string;
  hydrating: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
}) {
  const t = useTranslations("workbench");
  const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <aside className="flex flex-[0_0_240px] flex-col gap-4 overflow-y-auto border-r border-r-line px-10 py-16 max-md:max-h-[35dvh] max-md:flex-[1_1_100%] max-md:border-r-0 max-md:border-b max-md:border-b-line">
      <div className="flex items-center justify-between px-6 pt-0 pb-8">
        <span className="text-13 font-medium text-meta">
          {t("session.title")}
        </span>
        <IconButton
          icon="plus"
          label={t("session.new")}
          disabled={hydrating}
          onClick={onCreate}
        />
      </div>
      {hydrating && sorted.length === 0 ? (
        <div className="flex flex-col gap-14 px-10 py-8">
          <Skeleton height={14} width="80%" />
          <Skeleton height={14} width="60%" />
          <Skeleton height={14} width="70%" />
        </div>
      ) : (
        sorted.map((session) => (
          <SessionRow
            key={session.id}
            session={session}
            active={session.id === activeId}
            canDelete={sessions.length > 1}
            onSelect={() => onSelect(session.id)}
            onDelete={() => onDelete(session.id)}
            onRename={(title) => onRename(session.id, title)}
          />
        ))
      )}
      <BackgroundAnnouncer sessions={sessions} activeId={activeId} />
    </aside>
  );
}
