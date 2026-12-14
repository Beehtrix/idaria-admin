"use client";

import "@xyflow/react/dist/base.css";

import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
  getSmoothStepPath,
  MarkerType,
  ReactFlow,
  type ReactFlowProps,
  useInternalNode,
  useNodesStore,
} from "@xyflow/react";
import { useTranslations } from "next-intl";
import { createContext, useContext, useMemo } from "react";

import { cn } from "@/lib/cn";

import { FIT_VIEW_PADDING } from "./canvas-fit";
import type { CanvasEdgeData, CanvasEdgeSpec } from "./canvas-model";
import { type CanvasNode, CanvasViewContext, NODE_TYPES } from "./canvas-nodes";
import { LEVEL_GAP } from "./canvas-org-layout";
import { ORG_NODE_TYPES } from "./canvas-org-nodes";
import {
  alongTreePath,
  askPath,
  type Box,
  crossTeamPath,
  treePath,
} from "./canvas-peer-path";
import { CanvasViewAids, CanvasZoomBar } from "./canvas-view-aids";

export type CanvasEdge = Edge<CanvasEdgeData, "link">;

const DASH = "5 5";
/** „May use“: a permission, not a route; dotted so it never reads as one. */
const DOTS = "1.5 5";
/** The tree's lines turn halfway between a lead and its members. */
const TREE_TURN = LEVEL_GAP / 2;
/** A line taken back while another agent is in focus. */
const MUTED_OPACITY = 0.18;
/** Three short beads on a path that is 100 units long. */
const ACTIVE_BEADS = "5 28.33";

/** A line wears the colour of what it attaches to an agent. */
const KIND_COLOR: Record<CanvasEdgeData["kind"], string> = {
  binding: "var(--category-channel)",
  routing: "var(--category-channel)",
  grant: "var(--category-system)",
  mcp: "var(--category-system)",
  consultation: "var(--category-agent)",
  stack: "var(--line-strong)",
  external: "var(--line-strong)",
  access: "var(--category-channel)",
  entry: "var(--category-channel)",
  team: "var(--category-agent)",
};

function colorOf(data: CanvasEdgeData): string {
  if (data.kind !== "stack") return KIND_COLOR[data.kind];
  return data.stackSide === "channels" ? KIND_COLOR.binding : KIND_COLOR.grant;
}

/** Ids of the lines something travels on right now. */
export const ActiveEdgesContext = createContext<ReadonlySet<string>>(new Set());

/** Lines the instance derives, or a grant that is switched off. */
function isDashed(data: CanvasEdgeData): boolean {
  return (
    data.kind === "routing" ||
    data.kind === "mcp" ||
    data.kind === "external" ||
    (data.kind === "grant" &&
      (data.enabled === false || data.inactive === true))
  );
}

/** Where a card stands and how large it is drawn; `null` until measured. */
function useCardBox(nodeId: string): Box | null {
  const node = useInternalNode(nodeId);
  const { width, height } = node?.measured ?? {};
  if (!node || width === undefined || height === undefined) return null;
  return { ...node.internals.positionAbsolute, width, height };
}

/**
 * Every card drawn, for a line that has to pass between them. Only read
 * where `enabled`; a string keeps the line from redrawing on other changes.
 */
function useCardBoxes(enabled: boolean): Box[] {
  const key = useNodesStore((state) => {
    if (!enabled) return "";
    const boxes: string[] = [];
    for (const node of state.nodeLookup.values()) {
      const { width, height } = node.measured ?? {};
      if (
        node.type === "heading" ||
        width === undefined ||
        height === undefined
      ) {
        continue;
      }
      const { x, y } = node.internals.positionAbsolute;
      boxes.push(`${x},${y},${width},${height}`);
    }
    return boxes.join(";");
  });
  return useMemo(
    () =>
      key === ""
        ? []
        : key.split(";").map((entry) => {
            const [x, y, width, height] = entry.split(",").map(Number);
            return { x, y, width, height };
          }),
    [key],
  );
}

function LinkEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  data,
}: EdgeProps<CanvasEdge>) {
  const t = useTranslations("agent_canvas");
  const to = useTranslations("agent_org");
  const active = useContext(ActiveEdgesContext).has(id);
  const ends = {
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  };
  const muted = data?.muted === true;
  const team = data?.kind === "team";
  const { layout } = useContext(CanvasViewContext);
  const sourceBox = useCardBox(source);
  const targetBox = useCardBox(target);
  const peerKind =
    data?.kind === "consultation" || data?.kind === "team" ? data.kind : null;
  const tree = layout === "org" && sourceBox && targetBox;
  const cross = layout === "org" && team && data.extraLead === true;
  const cards = useCardBoxes(cross);
  const drawn = !tree
    ? null
    : data?.kind === "team"
      ? cross
        ? crossTeamPath(sourceBox, targetBox, cards)
        : treePath(sourceBox, targetBox, TREE_TURN)
      : data?.kind !== "consultation"
        ? null
        : data.alongTeam === "up"
          ? alongTreePath(targetBox, sourceBox, TREE_TURN)
          : askPath(sourceBox, targetBox);
  const [path, labelX, labelY] = drawn
    ? [drawn.path, drawn.labelX, drawn.labelY]
    : peerKind !== null
      ? // Cards of one column: steps keep the line readable.
        getSmoothStepPath({ ...ends, borderRadius: 20, offset: 26 })
      : getBezierPath(ends);
  // In the org chart „may ask“ is the lighter line beside the tree's.
  const light = layout === "org" && data?.kind === "consultation";
  const label = !data
    ? null
    : data.kind === "routing"
      ? [
          data.isDefault ? t("edge.default") : null,
          data.ownBot ? t("edge.own_bot") : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : data.kind === "grant" && data.enabled === false
        ? t("edge.off")
        : data.kind === "grant" && data.inactive === true
          ? t("edge.inactive")
          : data.kind === "consultation"
            ? // ADR 0379 — without a bot of its own the asked agent answers
              // in the web chat only.
              data.ownChannels?.length === 0
              ? t("edge.consultation_web_only")
              : t("edge.consultation")
            : data.kind === "access"
              ? to("edge.may_use")
              : null;
  const color = selected
    ? "var(--ink)"
    : data
      ? colorOf(data)
      : "var(--line-strong)";
  return (
    <>
      {active && (
        // The line glows in its own colour while something travels it.
        <path
          d={path}
          fill="none"
          className="animate-halo"
          style={{
            stroke: color,
            strokeWidth: 9,
            strokeOpacity: 0.22,
            strokeLinecap: "round",
            pointerEvents: "none",
          }}
        />
      )}
      <BaseEdge
        id={id}
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: color,
          // The tree's lines carry the chart: solid and a little stronger.
          strokeWidth: active ? 3 : team || selected ? 2 : light ? 1.25 : 1.5,
          strokeOpacity: muted
            ? MUTED_OPACITY
            : active || selected || team
              ? 1
              : light
                ? 0.7
                : 0.8,
          // A line in use reads as one solid lane, derived or not.
          strokeDasharray:
            !active && data?.kind === "access"
              ? DOTS
              : !active && data && (light || isDashed(data))
                ? DASH
                : undefined,
        }}
      />
      {active && (
        // Beads of light run inside the lane, in the direction of travel.
        <path
          d={path}
          fill="none"
          pathLength={100}
          className="animate-line-flow"
          style={{
            stroke: "var(--ground)",
            strokeWidth: 1.5,
            strokeLinecap: "round",
            strokeDasharray: ACTIVE_BEADS,
            pointerEvents: "none",
          }}
        />
      )}
      {label && !muted && (
        <EdgeLabelRenderer>
          <span
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
            className={
              selected
                ? "absolute rounded-small bg-ground px-4 py-1 text-11 text-ink"
                : "absolute rounded-small bg-ground px-4 py-1 text-11 text-meta"
            }
          >
            {label}
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const EDGE_TYPES = { link: LinkEdge };
const ALL_NODE_TYPES = { ...NODE_TYPES, ...ORG_NODE_TYPES };

export { FIT_VIEW_PADDING };

const ARROW = {
  type: MarkerType.ArrowClosed,
  color: KIND_COLOR.consultation,
  width: 14,
  height: 14,
};

/** A line of the model as React Flow draws it. */
export function toFlowEdge(
  spec: CanvasEdgeSpec,
  selectedId: string | null,
  muted = false,
): CanvasEdge {
  return {
    id: spec.id,
    type: "link",
    source: spec.source,
    sourceHandle: spec.sourceHandle,
    target: spec.target,
    targetHandle: spec.targetHandle,
    data: muted ? { ...spec.data, muted } : spec.data,
    selected: spec.id === selectedId,
    // Lines of the view say nothing a person could act on.
    // „May use“ is changed under Permissions, where the layers stay apart.
    ...(spec.data.kind === "stack" ||
    spec.data.kind === "external" ||
    spec.data.kind === "entry" ||
    spec.data.kind === "access"
      ? { selectable: false, focusable: false }
      : {}),
    // Who asks whom has a direction; every other line is a plain link.
    ...(spec.data.kind === "consultation" && !muted
      ? { markerEnd: ARROW }
      : {}),
  };
}

/** What stands above and below the canvas on the page, in px. */
const PAGE_CHROME = 320;

/** The dotted canvas of the workflow designer, here for the agents' links. */
export function AgentCanvas({
  reserve = 0,
  ...props
}: ReactFlowProps<CanvasNode, CanvasEdge> & {
  /** Height in px something below the canvas takes from it. */
  reserve?: number;
}) {
  return (
    <div
      style={
        reserve > 0
          ? { height: `calc(100vh - ${PAGE_CHROME + reserve}px)` }
          : undefined
      }
      className={cn(
        "relative box-content flex h-[calc(100vh-320px)] flex-col overflow-hidden rounded-panel border border-line bg-ground [background-image:radial-gradient(var(--line)_1px,_transparent_1px)] [background-size:20px_20px]",
        reserve > 0 ? "min-h-280" : "min-h-520",
      )}
    >
      <div className="min-h-0 flex-1">
        <ReactFlow<CanvasNode, CanvasEdge>
          nodeTypes={ALL_NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          proOptions={{ hideAttribution: true }}
          // xyflow 13 follows the OS colour scheme by default and would paint
          // its dark background over ours; the app themes the canvas itself.
          forceColorMode="light"
          minZoom={0.3}
          maxZoom={1.5}
          deleteKeyCode={null}
          zoomOnDoubleClick={false}
          // The wheel scrolls a chart longer than the view; pinch or
          // ⌘/Ctrl + wheel zooms.
          panOnScroll
          multiSelectionKeyCode={null}
          selectionKeyCode={null}
          fitView
          fitViewOptions={{ padding: FIT_VIEW_PADDING, maxZoom: 1 }}
          {...props}
        >
          {props.children}
        </ReactFlow>
      </div>
      <div className="flex h-36 shrink-0 items-center border-t border-line bg-surface px-8">
        <CanvasZoomBar />
        <span className="flex-1" />
        <CanvasViewAids />
      </div>
    </div>
  );
}
