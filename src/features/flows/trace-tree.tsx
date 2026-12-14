"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { type StatusTone, TraceRow } from "@/components/ui";

const LIMIT = 200;

type ToolCall = {
  callId?: string;
  toolName?: string;
  durationMs?: number;
  isError?: boolean;
  agentContext?: string;
  input?: unknown;
  output?: unknown;
  result?: unknown;
};

type Invocation = {
  index?: number;
  agentName?: string;
  durationMs?: number;
  subIterations?: number;
  status?: string;
  toolCalls?: ToolCall[];
};

type TraceShape = {
  iterations?: number;
  durationMs?: number;
  status?: string;
  error?: string;
  agentToolCalls?: ToolCall[];
  agentInvocations?: Invocation[];
};

function LongText({ text }: { text: string }) {
  const t = useTranslations("routines");
  const [open, setOpen] = useState(false);
  if (text.length <= LIMIT) {
    return <span className="break-all whitespace-pre-wrap">{text}</span>;
  }
  return (
    <span className="break-all whitespace-pre-wrap">
      {open ? text : `${text.slice(0, LIMIT)}…`}{" "}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="cursor-pointer border-0 bg-transparent p-0 text-13 font-medium text-ink"
      >
        {open
          ? t("trace.less")
          : t("trace.more", { count: text.length - LIMIT })}
      </button>
    </span>
  );
}

function JsonNode({
  name,
  value,
  depth,
}: {
  name: string;
  value: unknown;
  depth: number;
}) {
  const [open, setOpen] = useState(depth === 0);
  const nested = typeof value === "object" && value !== null;
  if (!nested) {
    return (
      <div className="flex gap-6 font-mono text-12 leading-[1.6]">
        <span className="shrink-0 text-meta">{name}:</span>
        {typeof value === "string" ? (
          <span className="min-w-0 text-text">
            <LongText text={value} />
          </span>
        ) : (
          <span className="text-ink">{String(value)}</span>
        )}
      </div>
    );
  }
  const entries = Array.isArray(value)
    ? value.map((item, index) => [String(index), item] as const)
    : Object.entries(value as Record<string, unknown>);
  return (
    <div className="font-mono text-12 leading-[1.6]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="cursor-pointer border-0 bg-transparent p-0 font-mono text-12 text-meta"
      >
        {open ? "▾" : "▸"} {name}{" "}
        {Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`}
      </button>
      {open && (
        <div className="ml-6 border-l border-l-line pl-10">
          {entries.map(([key, item]) => (
            <JsonNode key={key} name={key} value={item} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function callTone(call: ToolCall): StatusTone {
  return call.isError ? "down" : "ok";
}

function CallRow({ call, depth }: { call: ToolCall; depth: 1 | 2 }) {
  const t = useTranslations("routines");
  return (
    <TraceRow
      depth={depth}
      name={call.toolName ?? "–"}
      summary={call.agentContext}
      status={{
        tone: callTone(call),
        label: call.isError ? t("trace.error") : undefined,
      }}
      durationMs={call.durationMs ?? 0}
    >
      <div className="border-b border-b-line px-34 py-8">
        <JsonNode name={call.callId ?? "call"} value={call} depth={0} />
      </div>
    </TraceRow>
  );
}

/** Known trace shape as rows; whatever else the server keeps stays readable. */
export function TraceTree({ trace }: { trace: unknown }) {
  const t = useTranslations("routines");
  const shape = trace as TraceShape;
  const calls = Array.isArray(shape.agentToolCalls) ? shape.agentToolCalls : [];
  const invocations = Array.isArray(shape.agentInvocations)
    ? shape.agentInvocations
    : [];
  const failed = shape.status === "error";
  return (
    <>
      <TraceRow
        name={t("trace.agent")}
        summary={
          shape.error ??
          t("trace.iterations", {
            count: shape.iterations ?? 0,
          })
        }
        status={{
          tone: failed ? "down" : "ok",
          label: failed ? t("trace.error") : undefined,
        }}
        durationMs={shape.durationMs ?? 0}
        defaultOpen
      >
        {calls.map((call, index) => (
          <CallRow key={call.callId ?? index} call={call} depth={1} />
        ))}
      </TraceRow>
      {invocations.map((invocation, index) => (
        <TraceRow
          key={invocation.index ?? index}
          depth={1}
          name={invocation.agentName ?? "–"}
          summary={t("trace.sub_iterations", {
            count: invocation.subIterations ?? 0,
            tools: invocation.toolCalls?.length ?? 0,
          })}
          status={{
            tone: invocation.status === "error" ? "down" : "ok",
            label: invocation.status === "error" ? t("trace.error") : undefined,
          }}
          durationMs={invocation.durationMs ?? 0}
          defaultOpen
        >
          {(invocation.toolCalls ?? []).map((call, callIndex) => (
            <CallRow key={call.callId ?? callIndex} call={call} depth={2} />
          ))}
        </TraceRow>
      ))}
      <div className="px-12 py-10">
        <JsonNode name={t("trace.raw")} value={trace} depth={1} />
      </div>
    </>
  );
}
