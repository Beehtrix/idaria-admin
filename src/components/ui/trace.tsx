"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { cn } from "@/lib/cn";

import { Icon } from "./icon";
import { Status, type StatusTone } from "./status";

const INDENT = {
  0: "px-12",
  1: "pr-12 pl-34",
  2: "pr-12 pl-56",
};

const TEXT = { 12: "text-12", 13: "text-13" };

const SLOW_MS = 30_000;

export type TraceRowProps = {
  /** 0 iteration, 1 tool call or helper, 2 nested call. */
  depth?: keyof typeof INDENT;
  /** 13 for traces in their own right, 12 inside a chat turn. */
  size?: 12 | 13;
  name: ReactNode;
  /** Short summary after the name, cut off in one line. */
  summary?: ReactNode;
  status: { tone: StatusTone; label?: ReactNode };
  /** Duration in ms. Above 30 s it turns amber. */
  durationMs: number;
  /** Starts open. */
  defaultOpen?: boolean;
  /** Input, output, child rows. Shown on demand. */
  children?: ReactNode;
};

function formatDuration(ms: number, locale: string): string {
  const seconds = (ms / 1000).toLocaleString(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `${seconds} s`;
}

/** One line of the trace tree. Put rows into a flush `Pane`. */
export function TraceRow({
  depth = 0,
  size = 13,
  name,
  summary,
  status,
  durationMs,
  defaultOpen = false,
  children,
}: TraceRowProps) {
  const t = useTranslations("global");
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          "flex w-full cursor-pointer items-center gap-10 border-b border-b-line text-left hover:bg-surface",
          size === 12 ? "py-8" : "py-7",
          INDENT[depth],
        )}
      >
        <Icon
          name={open ? "chevron-down" : "chevron-right"}
          size={size === 12 ? 11 : 12}
          className="text-meta"
        />
        <span className={cn("font-mono text-ink", TEXT[size])}>{name}</span>
        <span
          className={cn(
            "min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-meta",
            TEXT[size],
          )}
        >
          {summary}
        </span>
        <Status tone={status.tone} size={size}>
          {status.label ?? t("status.ok")}
        </Status>
        <span
          className={cn(
            "font-mono text-12 tabular-nums",
            durationMs > SLOW_MS ? "text-status-warning" : "text-meta",
          )}
        >
          {formatDuration(durationMs, t("format.number_locale"))}
        </span>
      </button>
      {open && children}
    </>
  );
}
