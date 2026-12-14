import { type CanvasViewGraph, EXTERNAL_X, layoutFolded } from "./canvas-fold";
import { COLUMN_X, type Point } from "./canvas-model";
import type { CanvasNode, HeadingColumn } from "./canvas-nodes";

const HEADING_Y = -40;
const HEADINGS: readonly (readonly [HeadingColumn, number])[] = [
  ["channels", COLUMN_X.channel],
  ["agents", COLUMN_X.agent],
  ["systems", COLUMN_X.system],
  ["externals", EXTERNAL_X],
];

/**
 * The model's nodes as React Flow holds them. A node the administrator moved keeps
 * its place, every other one follows the columns; what React Flow measured
 * stays on the node so a reload does not blank the canvas.
 */
export function flowNodes(
  graph: CanvasViewGraph,
  current: readonly CanvasNode[],
  moved: ReadonlyMap<string, Point>,
  expanded: ReadonlySet<string>,
): CanvasNode[] {
  const layout = layoutFolded(graph.nodes, expanded);
  const previous = new Map(current.map((node) => [node.id, node]));
  const placed = graph.nodes.map((spec) => {
    const before = previous.get(spec.id);
    return {
      ...before,
      id: spec.id,
      type: spec.type,
      data: spec.data,
      position: moved.get(spec.id) ?? layout.get(spec.id) ?? { x: 0, y: 0 },
      // A stack is a switch and what a system reaches is read-only.
      ...(spec.type === "stack" || spec.type === "external"
        ? { selectable: false, focusable: false }
        : {}),
      ...(spec.type === "stack" ? { draggable: false } : {}),
    } as CanvasNode;
  });
  // Every column has its heading, also an empty one: it carries „add“.
  // The fourth column only stands while something is in it.
  const hasExternals = graph.nodes.some((node) => node.type === "external");
  const headings = HEADINGS.filter(
    ([column]) => column !== "externals" || hasExternals,
  ).map(([column, x]) => {
    const id = `heading:${column}`;
    return {
      ...previous.get(id),
      id,
      type: "heading",
      data: { column },
      position: { x, y: HEADING_Y },
      draggable: false,
      selectable: false,
      focusable: false,
    } as CanvasNode;
  });
  return [...headings, ...placed];
}
