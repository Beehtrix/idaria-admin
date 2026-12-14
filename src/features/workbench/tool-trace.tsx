"use client";

import { useTranslations } from "next-intl";

import {
  Code,
  InlineNotice,
  Pane,
  type StatusTone,
  TraceRow,
  useNow,
} from "@/components/ui";
import type { ToolEvent } from "@/lib/core/chat-sessions";

import {
  parseMcpAuthRequired,
  parseTaskStart,
  previewInput,
  stripNudgeBlock,
  type SubRow,
  subRows,
  taskLabel,
  type TaskSeed,
  toolSummary,
  VERY_SLOW_MS,
} from "./chat-model";
import { Payload } from "./payload";

function cleanOutput(output: string): string {
  return parseMcpAuthRequired(stripNudgeBlock(output)).cleaned;
}

function elapsedMs(
  tool: ToolEvent,
  now: number | null,
  endedAt: number | undefined,
): number {
  if (tool.durationMs !== undefined) return tool.durationMs;
  if (tool.startedAt === undefined) return tool.liveElapsedMs ?? 0;
  const until = endedAt ?? now ?? tool.startedAt;
  return Math.max(0, until - tool.startedAt);
}

function useToolStatus(
  tool: ToolEvent,
  running: boolean,
  durationMs: number,
): { tone: StatusTone; label?: string } {
  const t = useTranslations("workbench");
  if (tool.foreign) return { tone: "down", label: t("trace.foreign") };
  if (running && durationMs > VERY_SLOW_MS) {
    return { tone: "warn", label: t("trace.very_slow") };
  }
  if (running) return { tone: "neutral", label: t("trace.running") };
  if (tool.output === undefined) {
    return { tone: "rest", label: t("trace.no_result") };
  }
  if (tool.isError) return { tone: "down", label: t("trace.failed") };
  return { tone: "ok" };
}

function SubCall({ row, endedAt }: { row: SubCallRow; endedAt?: number }) {
  const t = useTranslations("workbench");
  const running = !row.result && endedAt === undefined;
  const now = useNow(1000, running);
  const result = row.result;
  const tone: StatusTone = result
    ? result.isError
      ? "down"
      : "ok"
    : running
      ? "neutral"
      : "rest";
  let label: string | undefined;
  if (running) label = t("trace.running");
  else if (!result) label = t("trace.no_result");
  else if (result.isError) label = t("trace.failed");
  return (
    <TraceRow
      size={12}
      depth={1}
      name={row.name}
      summary={previewInput(row.input)}
      status={{ tone, label }}
      durationMs={
        result?.durationMs ?? Math.max(0, (endedAt ?? now ?? row.at) - row.at)
      }
    >
      <div className="flex flex-col gap-10 border-b border-b-line bg-surface py-10 pr-12 pl-34">
        <Payload label={t("trace.input")} value={row.input} />
        {result && <Payload label={t("trace.output")} value={result.output} />}
      </div>
    </TraceRow>
  );
}

type SubCallRow = Extract<SubRow, { kind: "call" }>;

function SubTrace({
  tool,
  endedAt,
}: {
  tool: ToolEvent;
  endedAt: number | undefined;
}) {
  const t = useTranslations("workbench");
  return subRows(tool.subEvents ?? []).map((row, index) =>
    row.kind === "iteration" ? (
      <div
        key={`iteration-${index}`}
        className="border-b border-b-line py-5 pr-12 pl-34 text-12 text-meta"
      >
        {t("trace.iteration", { iteration: row.iteration })}
      </div>
    ) : (
      <SubCall key={`${row.id}-${index}`} row={row} endedAt={endedAt} />
    ),
  );
}

function TaskStarted({ seed }: { seed: TaskSeed }) {
  const t = useTranslations("workbench");
  return (
    <div className="flex flex-col gap-4 border-b border-b-line bg-surface px-12 py-10 text-13 text-text">
      <span>{t("task.deferred")}</span>
      <span className="text-12 text-meta">
        {t("task.id")} <Code size={12}>{seed.taskId}</Code> · {t("task.phase")}{" "}
        <Code size={12}>{seed.phase}</Code>
      </span>
    </div>
  );
}

function ToolRow({ tool, endedAt }: { tool: ToolEvent; endedAt?: number }) {
  const t = useTranslations("workbench");
  const running = tool.output === undefined && endedAt === undefined;
  const now = useNow(1000, running);
  const durationMs = elapsedMs(tool, now, endedAt);
  const status = useToolStatus(tool, running, durationMs);
  const seed = parseTaskStart(tool);
  if (seed) {
    return (
      <TraceRow
        size={12}
        name={tool.name}
        summary={t("task.started", { label: taskLabel(seed.tool) })}
        status={{ tone: "neutral", label: t("task.running") }}
        durationMs={durationMs}
      >
        <TaskStarted seed={seed} />
      </TraceRow>
    );
  }
  const calls = (tool.subEvents ?? []).filter(
    (event) => event.kind === "tool_use",
  ).length;
  const preview = toolSummary(tool);
  return (
    <TraceRow
      key={tool.foreign ? "foreign" : "own"}
      size={12}
      name={tool.name}
      summary={
        calls > 0
          ? `${t("trace.sub_calls", { count: calls })}${preview ? ` · ${preview}` : ""}`
          : preview
      }
      status={status}
      durationMs={durationMs}
      defaultOpen={tool.foreign === true}
    >
      <div className="flex flex-col gap-10 border-b border-b-line bg-surface px-12 py-10">
        {tool.foreign && (
          <InlineNotice tone="down" title={t("trace.foreign")}>
            {t("trace.foreign_explain")}
          </InlineNotice>
        )}
        <Payload label={t("trace.input")} value={tool.input} />
        {tool.output !== undefined && (
          <Payload label={t("trace.output")} value={cleanOutput(tool.output)} />
        )}
      </div>
      <SubTrace tool={tool} endedAt={endedAt} />
    </TraceRow>
  );
}

/** Live call stack of a turn: tools, helpers, their inner calls. */
export function ToolTrace({
  tools,
  endedAt,
}: {
  tools: readonly ToolEvent[];
  /** Set once the turn ended: a call without a result then never gets one. */
  endedAt: number | undefined;
}) {
  const t = useTranslations("workbench");
  return (
    <Pane flush title={t("trace.title", { count: tools.length })}>
      {tools.map((tool) => (
        <ToolRow key={tool.id} tool={tool} endedAt={endedAt} />
      ))}
    </Pane>
  );
}
