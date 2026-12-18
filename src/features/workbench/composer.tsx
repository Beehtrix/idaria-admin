"use client";

import { useTranslations } from "next-intl";
import {
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { IconButton, InlineNotice } from "@/components/ui";
import { cn } from "@/lib/cn";
import { steerActiveTurn } from "@/lib/core/api";
import type { DeletedPendingFiles } from "@/lib/core/chat-sessions";
import {
  filesFromDataTransfer,
  type UploadedFile,
} from "@/lib/core/chat-uploads";
import { isSendKey } from "@/lib/core/composer-keys";
import type { ComposerUploads } from "@/lib/core/use-composer-uploads";

import { STEER_MAX_LENGTH, withReturnedSteer } from "./chat-model";
import { AttachButton, ComposerUploadList } from "./composer-uploads";

const NOTICE_MS = 4000;
const PARTIAL_NOTICE_MS = 10_000;

export type ResetResult = "cleared" | "partial" | "empty" | "delete_failed";
type SteerNotice = "sent" | "ended" | "too_long";

/** Fades a transient note after a while. */
function useExpiring<T>(ms: number, onExpire?: () => void) {
  const [value, setValue] = useState<T | null>(null);
  const expire = useRef(onExpire);
  useEffect(() => {
    expire.current = onExpire;
  }, [onExpire]);
  useEffect(() => {
    if (value === null) return undefined;
    const timer = window.setTimeout(() => {
      setValue(null);
      expire.current?.();
    }, ms);
    return () => window.clearTimeout(timer);
  }, [ms, value]);
  return [value, setValue] as const;
}

function ResetNote({
  result,
  onDone,
}: {
  result: ResetResult;
  onDone: () => void;
}) {
  const t = useTranslations("workbench");
  const ms =
    result === "partial" || result === "delete_failed"
      ? PARTIAL_NOTICE_MS
      : NOTICE_MS;
  useEffect(() => {
    const timer = window.setTimeout(onDone, ms);
    return () => window.clearTimeout(timer);
  }, [ms, onDone]);
  if (result === "partial") {
    return (
      <InlineNotice tone="warn" title={t("reset.partial_title")}>
        {t("reset.partial_body")}
      </InlineNotice>
    );
  }
  if (result === "delete_failed") {
    return (
      <InlineNotice tone="warn" title={t("session.delete_failed_title")}>
        {t("session.delete_failed_body")}
      </InlineNotice>
    );
  }
  return (
    <span role="status" className="text-12 text-meta">
      {t(result === "cleared" ? "reset.cleared" : "reset.empty")}
    </span>
  );
}

/** A deleted chat left generated files the server deletes later. */
function PendingFilesNote({
  count,
  onDone,
}: {
  count: number;
  onDone: () => void;
}) {
  const t = useTranslations("workbench");
  useEffect(() => {
    const timer = window.setTimeout(onDone, PARTIAL_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [onDone]);
  return (
    <InlineNotice tone="warn" title={t("delete.pending_files_title")}>
      {t("delete.pending_files_body", { count })}
    </InlineNotice>
  );
}

function hasFiles(event: { dataTransfer: DataTransfer }): boolean {
  return event.dataTransfer.types.includes("Files");
}

export function Composer({
  sessionId,
  agentName,
  sending,
  hydrating,
  uploads,
  resetResult,
  onResetNoteDone,
  pendingFiles = null,
  onPendingFilesNoteDone,
  onSend,
  onStop,
  resetControl,
}: {
  sessionId: string;
  agentName: string;
  sending: boolean;
  hydrating: boolean;
  /** #2336 — the files attached to this chat's next message. */
  uploads: ComposerUploads;
  resetResult: ResetResult | null;
  onResetNoteDone: () => void;
  /** Generated files of a just deleted chat that are deleted later. */
  pendingFiles?: DeletedPendingFiles | null;
  onPendingFilesNoteDone?: () => void;
  /** False when the store refused the turn; text and files then stay. */
  onSend: (text: string, files: UploadedFile[]) => boolean;
  onStop: () => void;
  resetControl: React.ReactNode;
}) {
  const t = useTranslations("workbench");
  const [text, setText] = useState("");
  const [waitingSteers, setWaitingSteers] = useState(0);
  const sessionRef = useRef(sessionId);
  useEffect(() => {
    sessionRef.current = sessionId;
  }, [sessionId]);
  const [notice, setNotice] = useExpiring<SteerNotice>(NOTICE_MS);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const trimmed = text.trim();
  const files = uploads.ready;
  const canSend =
    (trimmed.length > 0 || files.length > 0) && !uploads.busy && !hydrating;

  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${input.scrollHeight}px`;
  }, [text]);

  const send = () => {
    if (!canSend) return;
    if (onSend(trimmed, files)) {
      setText("");
      if (files.length > 0) uploads.clear();
    }
    inputRef.current?.focus();
  };

  // The core answers a steer only once the turn applied it or can no longer
  // apply it, which can take a whole model call. The field is free for the
  // next steer meanwhile; a steer that was not applied comes back into it.
  const steer = async () => {
    if (!trimmed) return;
    if (trimmed.length > STEER_MAX_LENGTH) {
      setNotice("too_long");
      return;
    }
    const message = trimmed;
    const steeredSession = sessionId;
    setText("");
    setWaitingSteers((n) => n + 1);
    setNotice(null);
    inputRef.current?.focus();
    const outcome = await steerActiveTurn(steeredSession, message).catch(
      () => "no_active_turn" as const,
    );
    setWaitingSteers((n) => n - 1);
    if (outcome === "applied") {
      setNotice("sent");
      return;
    }
    if (sessionRef.current === steeredSession) {
      setText((current) => withReturnedSteer(current, message));
    }
    setNotice("ended");
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (!isSendKey(event)) return;
    event.preventDefault();
    if (sending) void steer();
    else send();
  };

  const placeholder = sending
    ? t("composer.steer_placeholder")
    : t("composer.placeholder", { agent: agentName });

  return (
    <div
      className="flex flex-col gap-6"
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
          return;
        }
        setDragging(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDragging(false);
        if (!hydrating)
          uploads.addFiles(filesFromDataTransfer(event.dataTransfer));
      }}
    >
      {dragging && (
        <span role="status" className="text-12 text-meta">
          {t("upload.drop_hint")}
        </span>
      )}
      <ComposerUploadList uploads={uploads.uploads} onRemove={uploads.remove} />
      {sending && (
        <span role="status" className="text-12 text-meta">
          {t(
            notice
              ? `steer.${notice}`
              : waitingSteers > 0
                ? "steer.waiting"
                : "steer.hint",
          )}
        </span>
      )}
      {resetResult && (
        <ResetNote result={resetResult} onDone={onResetNoteDone} />
      )}
      {pendingFiles !== null && onPendingFilesNoteDone && (
        <PendingFilesNote
          key={pendingFiles.id}
          count={pendingFiles.count}
          onDone={onPendingFilesNoteDone}
        />
      )}
      <div
        className={cn(
          "flex items-center gap-8 rounded-12 border bg-lit py-8 pr-8 pl-8 transition-colors duration-150 ease-light focus-within:border-ink focus-within:ring-focus",
          dragging ? "border-ink ring-focus" : "border-line-strong",
        )}
      >
        <AttachButton disabled={hydrating} onFiles={uploads.addFiles} />
        <div className="relative flex min-w-0 flex-1">
          <textarea
            ref={inputRef}
            rows={1}
            aria-label={t("composer.label")}
            disabled={hydrating}
            value={text}
            placeholder={placeholder}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            onPaste={(event) => {
              // A pasted file (screenshot, copied file) is attached.
              const pasted = filesFromDataTransfer(event.clipboardData);
              if (pasted.length === 0) return;
              event.preventDefault();
              uploads.addFiles(pasted);
            }}
            className="max-h-200 min-w-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent p-0 text-15 leading-[1.45] text-ink outline-none placeholder:text-meta"
          />
        </div>
        {sending ? (
          // Steer takes the place of Send, so the second click of a double
          // click on Send lands on a button the cleared field disables.
          <>
            <IconButton
              icon="pause"
              label={t("button.stop")}
              onClick={onStop}
            />
            <IconButton
              icon="arrow-right"
              label={t("composer.steer")}
              disabled={!trimmed}
              onClick={() => void steer()}
            />
          </>
        ) : (
          <span
            className="inline-flex"
            title={uploads.busy ? t("upload.wait") : undefined}
          >
            <IconButton
              icon="arrow-right"
              label={t("composer.send")}
              disabled={!canSend}
              onClick={send}
            />
          </span>
        )}
      </div>
      <span className="text-12 text-meta">
        {t("composer.keys")} · {resetControl}
      </span>
    </div>
  );
}
