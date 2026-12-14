"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Code,
  Hint,
  Row,
  Stack,
  type StatusTone,
  TextLink,
  TraceRow,
} from "@/components/ui";

import { useKnowledgeFormat } from "../shared/use-knowledge-format";
import type {
  GraphNode,
  RunToolCallView,
  RunTraceView,
  SessionTurn,
  SessionView,
} from "./graph-types";
import { isLoaded, type Lazy } from "./use-lazy-cache";

function tone(status: string): StatusTone {
  if (status === "success") return "ok";
  if (status === "error") return "down";
  return "neutral";
}

function EntityLinks({
  entities,
  onSelect,
}: {
  entities: readonly GraphNode[];
  onSelect: (id: string) => void;
}) {
  return (
    <Row gap={8}>
      {entities.map((entity) => (
        <button
          key={entity.id}
          type="button"
          title={entity.id}
          onClick={() => onSelect(entity.id)}
          className="cursor-pointer border-0 bg-transparent p-0 font-mono text-12 text-text hover:text-ink"
        >
          {String(
            entity.props["displayName"] ??
              entity.props["externalId"] ??
              entity.id,
          )}
        </button>
      ))}
    </Row>
  );
}

function ToolRow({
  call,
  depth,
  onSelect,
}: {
  call: RunToolCallView;
  depth: 1 | 2;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations("graph");
  const failed = call.node.props["isError"] === true;
  return (
    <TraceRow
      depth={depth}
      name={String(call.node.props["toolName"] ?? "?")}
      durationMs={Number(call.node.props["durationMs"] ?? 0)}
      status={{
        tone: failed ? "down" : "ok",
        label: t(failed ? "list.tool_failed" : "list.tool_ok"),
      }}
    >
      {call.producedEntities.length > 0 ? (
        <div className="px-34 py-8">
          <EntityLinks entities={call.producedEntities} onSelect={onSelect} />
        </div>
      ) : (
        <div className="px-34 py-8">
          <Hint>{t("list.no_produced")}</Hint>
        </div>
      )}
    </TraceRow>
  );
}

function RunTrace({
  run,
  onSelect,
}: {
  run: RunTraceView;
  onSelect: (id: string) => void;
}) {
  const t = useTranslations("graph");
  const status = String(run.run.props["status"] ?? "unknown");
  const iterations = Number(run.run.props["iterations"] ?? 0);
  const user = run.user ? String(run.user.props["userId"] ?? "") : null;
  const empty =
    run.agentToolCalls.length === 0 && run.agentInvocations.length === 0;
  return (
    <div>
      <TraceRow
        defaultOpen
        name={t("list.run")}
        summary={[
          t("list.iterations", { count: iterations }),
          user ? user.slice(0, 16) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        durationMs={Number(run.run.props["durationMs"] ?? 0)}
        status={{ tone: tone(status), label: status }}
      >
        {run.agentToolCalls.map((call) => (
          <ToolRow
            key={call.node.id}
            call={call}
            depth={1}
            onSelect={onSelect}
          />
        ))}
        {run.agentInvocations.map((invocation) => {
          const invocationStatus = String(
            invocation.node.props["status"] ?? "unknown",
          );
          return (
            <TraceRow
              key={invocation.node.id}
              depth={1}
              name={String(
                invocation.node.props["agentName"] ?? invocation.node.id,
              )}
              summary={t("list.tool_calls", {
                count: invocation.toolCalls.length,
              })}
              durationMs={Number(invocation.node.props["durationMs"] ?? 0)}
              status={{ tone: tone(invocationStatus), label: invocationStatus }}
            >
              {invocation.toolCalls.map((call) => (
                <ToolRow
                  key={call.node.id}
                  call={call}
                  depth={2}
                  onSelect={onSelect}
                />
              ))}
            </TraceRow>
          );
        })}
        {empty && (
          <div className="px-34 py-8">
            <Hint>{t("list.no_tools")}</Hint>
          </div>
        )}
      </TraceRow>
    </div>
  );
}

function TurnRow({
  item,
  run,
  onLoadRun,
  onSelectEntity,
}: {
  item: SessionTurn;
  run: Lazy<RunTraceView> | undefined;
  onLoadRun: () => void;
  onSelectEntity: (id: string) => void;
}) {
  const t = useTranslations("graph");
  const format = useKnowledgeFormat();
  const [open, setOpen] = useState(false);
  const { turn, entities } = item;
  const tools = Number(turn.props["toolCalls"]);

  return (
    <div className="flex flex-col gap-8 border-b border-b-line px-14 py-12">
      <Row justify="between">
        <Hint>
          {format.dateTime(String(turn.props["time"] ?? ""))}
          {Number.isFinite(tools) && ` · ${t("list.tools", { count: tools })}`}
        </Hint>
        <TextLink
          icon={open ? "chevron-down" : "chevron-right"}
          onClick={() => {
            if (!open) onLoadRun();
            setOpen(!open);
          }}
        >
          {t("list.run_trace")}
        </TextLink>
      </Row>
      <span className="text-14 leading-[1.5] text-ink">
        {String(turn.props["userMessage"] ?? "")}
      </span>
      {entities.length > 0 ? (
        <EntityLinks entities={entities} onSelect={onSelectEntity} />
      ) : (
        <Hint>{t("list.no_entities")}</Hint>
      )}
      {open && (
        <Stack gap={8}>
          {run === "loading" && <Hint>{t("list.loading_run")}</Hint>}
          {run === "missing" && <Hint>{t("list.no_run")}</Hint>}
          {isLoaded(run) && (
            <div className="rounded-control border border-line">
              <RunTrace run={run} onSelect={onSelectEntity} />
            </div>
          )}
        </Stack>
      )}
    </div>
  );
}

export type GraphListProps = {
  view: SessionView;
  runs: Record<string, Lazy<RunTraceView>>;
  onLoadRun: (turnId: string) => void;
  onSelectEntity: (id: string) => void;
};

export function GraphList({
  view,
  runs,
  onLoadRun,
  onSelectEntity,
}: GraphListProps) {
  const t = useTranslations("graph");
  if (view.turns.length === 0) {
    return (
      <div className="p-14">
        <Hint>{t("list.empty")}</Hint>
      </div>
    );
  }
  return (
    <div>
      <div className="border-b border-b-line px-14 py-10">
        <Code size={12} color="meta">
          {view.session.id}
        </Code>
      </div>
      {view.turns.map((item) => (
        <TurnRow
          key={item.turn.id}
          item={item}
          run={runs[item.turn.id]}
          onLoadRun={() => onLoadRun(item.turn.id)}
          onSelectEntity={onSelectEntity}
        />
      ))}
    </div>
  );
}
