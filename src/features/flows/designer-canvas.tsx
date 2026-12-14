"use client";

import "@xyflow/react/dist/base.css";

import {
  BaseEdge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
  Handle,
  MarkerType,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  type ReactFlowProps,
} from "@xyflow/react";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext } from "react";

import { Icon, type IconName, Status, type StatusTone } from "@/components/ui";
import { cn } from "@/lib/cn";

import { conditionLabel } from "./condition";
import { shortCron } from "./cron";
import { describeActionId, type StepDraft, type StepKind } from "./graph";
import {
  type NodeRunState,
  type PhaseState,
  readStepDisplay,
  readTransitionLabel,
  type SummaryEntry,
  type SummaryTone,
} from "./run-model";

export const TRIGGER_NODE = "__trigger";

export type PhaseBandData = {
  number: number;
  label: string;
  description?: string;
  width: number;
  height: number;
  state?: PhaseState;
};

export type StepNode = Node<StepDraft, "step">;
export type TriggerNode = Node<Record<string, never>, "trigger">;
export type PhaseNode = Node<PhaseBandData, "phase">;
export type CanvasNode = StepNode | TriggerNode | PhaseNode;

/** ADR 0417 — a run laid over the canvas: what each step did, with its numbers. */
export type CanvasRunOverlay = {
  states: ReadonlyMap<string, NodeRunState>;
  summaries: ReadonlyMap<string, readonly SummaryEntry[]>;
  triggeredAt?: string;
};

export type CanvasView = {
  triggerKind: string;
  triggerValue: string;
  agentName: (slug: string) => string | undefined;
  groupName: (key: string) => string | undefined;
  /** Human name of an MCP server id, from the action catalog. */
  serverName?: (serverId: string) => string | undefined;
  overlay?: CanvasRunOverlay | null;
};

export const CanvasViewContext = createContext<CanvasView>({
  triggerKind: "manual",
  triggerValue: "",
  agentName: () => undefined,
  groupName: () => undefined,
});

const SUMMARY_TONE: Record<SummaryTone, StatusTone> = {
  success: "ok",
  warning: "warn",
  danger: "down",
  neutral: "neutral",
};

const STATE_TONE: Record<NodeRunState, StatusTone> = {
  done: "ok",
  recovered: "warn",
  current: "neutral",
  waiting: "neutral",
  failed: "down",
  skipped: "rest",
  pending: "rest",
};

/** The run line of a card: the step's own numbers, or what happened to it. */
function RunLine({
  state,
  summary,
}: {
  state: NodeRunState;
  summary: readonly SummaryEntry[];
}) {
  const t = useTranslations("workflows");
  if (summary.length === 0 || state === "failed" || state === "skipped") {
    return (
      <Status tone={STATE_TONE[state]} size={12}>
        {t(`canvas.state_${state}`)}
      </Status>
    );
  }
  const [first, ...rest] = summary;
  return (
    <span className="flex min-w-0 items-center gap-6 overflow-hidden whitespace-nowrap">
      {first && (
        <Status tone={SUMMARY_TONE[first.tone]} size={12}>
          <span className="tabular-nums">
            {first.value} {first.label}
          </span>
        </Status>
      )}
      {rest.length > 0 && (
        <span className="overflow-hidden text-12 text-ellipsis text-meta tabular-nums">
          {rest.map((entry) => `${entry.value} ${entry.label}`).join(" · ")}
        </span>
      )}
    </span>
  );
}

const KIND_ICON: Record<StepKind, IconName> = {
  agent: "target",
  action: "play",
  human: "users",
  timer: "clock",
};

function NodeCard({
  icon,
  kind,
  entry,
  title,
  description,
  detail,
  hideDetail,
  selected,
  run,
}: {
  icon: IconName;
  kind: string;
  entry?: string;
  title: string;
  description?: string;
  detail: string;
  hideDetail?: boolean;
  selected?: boolean;
  run?: { state: NodeRunState; summary: readonly SummaryEntry[] };
}) {
  const state = run?.state;
  return (
    <div
      title={
        hideDetail
          ? [description, detail].filter(Boolean).join("\n")
          : description
      }
      className={cn(
        "flex w-220 cursor-pointer flex-col gap-4 rounded-control px-12 py-10 text-left shadow-lit",
        selected || state === "current" || state === "waiting"
          ? "border-[1.5px] border-ink bg-lit"
          : state === "failed"
            ? "border-[1.5px] border-status-danger bg-surface"
            : "border border-line-strong bg-surface",
        (state === "skipped" || state === "pending") && "opacity-[.55]",
      )}
    >
      <span className="flex items-center gap-6">
        <Icon name={icon} size={13} className="text-meta" />
        <span className="text-11 text-meta">{kind}</span>
        <span className="flex-1" />
        {entry && <span className="text-11 text-meta">{entry}</span>}
      </span>
      <span className="overflow-hidden text-14 font-medium text-ellipsis whitespace-nowrap text-ink">
        {title}
      </span>
      {!hideDetail && (
        <span className="overflow-hidden font-mono text-11 text-ellipsis whitespace-nowrap text-meta">
          {detail}
        </span>
      )}
      {/* The tooltip is mouse-only; screen readers get the same text here. */}
      {(description || hideDetail) && (
        <span className="sr-only">
          {[description, hideDetail ? detail : null].filter(Boolean).join(". ")}
        </span>
      )}
      {run && <RunLine state={run.state} summary={run.summary} />}
    </div>
  );
}

// A ring, not a dot: a filled dot belongs to the agent.
const HANDLE =
  "!h-11 !min-h-0 !w-11 !min-w-0 !rounded-pill !border-2 !border-solid !border-meta !bg-ground after:absolute after:-inset-7 after:content-[''] hover:!border-ink";

// Sideways exit of a fallback edge: only the edge itself shows it.
const HIDDEN_HANDLE = "!h-8 !w-8 !min-w-0 !border-0 !opacity-0";

/** Source handle of a fallback edge: it leaves the node sideways. */
export const FALLBACK_HANDLE = "fallback";

function StepNodeView({ data, selected }: NodeProps<StepNode>) {
  const t = useTranslations("workflows");
  const locale = useLocale();
  const view = useContext(CanvasViewContext);
  const action =
    data.kind === "action" ? describeActionId(data.actionId) : null;
  const ref =
    data.kind === "agent"
      ? data.agentId
      : data.kind === "action"
        ? (action?.label ?? "")
        : data.kind === "human"
          ? data.human.principalRef
          : "";
  const group = data.kind === "human" ? view.groupName(ref) : undefined;
  const display = readStepDisplay(data.raw, locale);
  const server = action?.server ? view.serverName?.(action.server) : undefined;
  const title =
    display.label ??
    (data.kind === "agent"
      ? view.agentName(data.agentId) || data.stepId
      : data.kind === "human"
        ? group
          ? t("designer.human_title", { group })
          : data.human.message.trim() || data.stepId
        : ref || data.stepId);
  const technical = [
    data.stepId,
    ref || "–",
    action?.isMcp && !server ? t("designer.mcp") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const overlay = view.overlay;
  const run = overlay
    ? {
        state: overlay.states.get(data.stepId) ?? "pending",
        summary: overlay.summaries.get(data.stepId) ?? [],
      }
    : undefined;
  return (
    <>
      <Handle type="target" position={Position.Top} className={HANDLE} />
      <NodeCard
        icon={KIND_ICON[data.kind]}
        kind={
          server
            ? `${t(`designer.kind_${data.kind}`)} · ${server}`
            : t(`designer.kind_${data.kind}`)
        }
        entry={data.isEntry ? t("designer.entry") : undefined}
        title={title}
        description={display.description}
        detail={technical}
        // ADR 0417 — a titled step keeps its ids out of the card (tooltip only).
        hideDetail={display.label !== undefined}
        selected={selected}
        run={run}
      />
      <Handle type="source" position={Position.Bottom} className={HANDLE} />
      <Handle
        id={FALLBACK_HANDLE}
        type="source"
        position={Position.Right}
        isConnectable={false}
        className={HIDDEN_HANDLE}
      />
    </>
  );
}

function TriggerNodeView() {
  const t = useTranslations("workflows");
  const { triggerKind, triggerValue, overlay } = useContext(CanvasViewContext);
  const short = triggerKind === "cron" ? shortCron(triggerValue, t) : null;
  return (
    <>
      <NodeCard
        icon="clock"
        kind={t("designer.trigger")}
        title={
          short ??
          (t.has(`trigger.${triggerKind}`)
            ? t(`trigger.${triggerKind}`)
            : triggerKind)
        }
        detail={[triggerKind, triggerValue].filter(Boolean).join(" · ")}
        run={overlay ? { state: "done", summary: [] } : undefined}
      />
      <Handle
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className={HANDLE}
      />
    </>
  );
}

export type EdgeData = {
  guard: string;
  fallback?: string;
  /** Transition fields the designer keeps but does not edit (ADR 0417 `label`). */
  extra?: Record<string, unknown>;
};

function LabeledEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  data,
}: EdgeProps) {
  const t = useTranslations("workflows");
  const locale = useLocale();
  const [path] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 20,
  });
  const edge = data as EdgeData | undefined;
  const guard = edge?.guard ?? "";
  const named = readTransitionLabel(edge?.extra, locale);
  const condition = guard.trim()
    ? (conditionLabel(guard) ?? t("designer.guard_set"))
    : null;
  // ADR 0417 — a named edge says what it means; the expression stays in the tooltip.
  const label = edge?.fallback ?? named ?? condition;
  return (
    <>
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: selected ? "var(--ink)" : "var(--line-strong)",
          strokeWidth: 1.5,
        }}
      />
      {label && (
        <EdgeLabelRenderer>
          <span
            style={{
              transform: `translate(${targetX + 10}px, ${targetY - (edge?.fallback ? 60 : 28)}px)`,
            }}
            title={named && condition ? condition : undefined}
            className={cn(
              "pointer-events-auto absolute rounded-small bg-ground px-4 py-1 text-11 text-text",
              !named && !edge?.fallback && "font-mono",
            )}
          >
            {label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const PHASE_TONE: Record<PhaseState, StatusTone> = {
  done: "ok",
  current: "neutral",
  failed: "down",
  pending: "rest",
  skipped: "rest",
};

/** A phase band behind its row: number, name, what it does, how it went. */
function PhaseBandView({ data }: NodeProps<PhaseNode>) {
  const t = useTranslations("workflows");
  return (
    <div
      style={{ width: data.width, height: data.height }}
      className="pointer-events-none flex items-start rounded-panel border border-line bg-surface/60 px-14 py-12"
    >
      <span className="flex w-160 shrink-0 gap-8">
        <span className="text-13 font-medium text-meta tabular-nums">
          {data.number}
        </span>
        <span className="flex min-w-0 flex-col gap-4">
          <span className="text-14 font-medium text-ink">{data.label}</span>
          {data.description && (
            <span className="text-12 leading-[1.4] text-meta">
              {data.description}
            </span>
          )}
          {data.state && (
            <Status tone={PHASE_TONE[data.state]} size={12}>
              {t(`canvas.phase_${data.state}`)}
            </Status>
          )}
        </span>
      </span>
    </div>
  );
}

const NODE_TYPES = {
  step: StepNodeView,
  trigger: TriggerNodeView,
  phase: PhaseBandView,
};
const EDGE_TYPES = { labeled: LabeledEdge };

export const EDGE_DEFAULTS = {
  type: "labeled",
  markerEnd: {
    type: MarkerType.ArrowClosed,
    color: "var(--line-strong)",
    width: 14,
    height: 14,
  },
};

/** The dotted canvas of the board around React Flow. */
export function WorkflowCanvas(
  props: ReactFlowProps<CanvasNode> & {
    readOnly?: boolean;
    heightClass?: string;
    /** Pixel height that wins over `heightClass`: a phased graph grows. */
    height?: number;
  },
) {
  const { readOnly, heightClass = "h-560", height, ...flow } = props;
  return (
    <div className="overflow-x-auto">
      <div
        className={cn(
          "relative box-content overflow-hidden rounded-panel border border-line bg-ground [background-image:radial-gradient(var(--line)_1px,_transparent_1px)] [background-size:20px_20px]",
          !readOnly && "min-w-760",
          height === undefined && heightClass,
        )}
        style={height === undefined ? undefined : { height }}
      >
        <ReactFlow<CanvasNode>
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          proOptions={{ hideAttribution: true }}
          // xyflow 13 follows the OS colour scheme by default and would paint
          // its dark background over ours; the app themes the canvas itself.
          forceColorMode="light"
          minZoom={0.4}
          maxZoom={1.5}
          deleteKeyCode={null}
          nodesDraggable={!readOnly}
          nodesConnectable={!readOnly}
          elementsSelectable={!readOnly}
          panOnScroll={false}
          preventScrolling={false}
          {...flow}
        />
      </div>
    </div>
  );
}
