"use client";

import cytoscape, {
  type Core,
  type EventObject,
  type LayoutOptions,
} from "cytoscape";
import fcose from "cytoscape-fcose";
import { useTranslations } from "next-intl";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Button,
  Hint,
  Row,
  SearchInput,
  Segmented,
  Spacer,
} from "@/components/ui";

import { buildGraph, type GraphInput } from "./graph-elements";
import { treePositions } from "./graph-layout";
import { GraphLegend } from "./graph-legend";
import {
  buildStylesheet,
  type Light,
  type NodeFamily,
  nodeLight,
  type Palette,
  readPalette,
} from "./graph-style";
import type { GraphNode } from "./graph-types";

type Arrangement = "tree" | "network";

const FAMILIES: readonly NodeFamily[] = [
  "chat",
  "knowledge",
  "entity",
  "plan",
  "issue",
];

const CANVAS_PADDING = 48;
const TOOLBAR_HEIGHT = 72;
const READABLE_ZOOM = 0.8;

let registered = false;
function ensureFcose() {
  if (registered) return;
  cytoscape.use(fcose);
  registered = true;
}

function networkLayout(count: number, sparse: boolean): LayoutOptions {
  const tiny = count < 50;
  const heavy = count > 200;
  const huge = count > 600;
  const repulsion = huge ? 12000 : tiny ? 40000 : 24000;
  const length = huge ? 140 : tiny ? 240 : 180;
  return {
    name: "fcose",
    animate: !heavy,
    animationDuration: heavy ? 0 : 400,
    randomize: true,
    nodeRepulsion: () => (sparse ? repulsion * 1.8 : repulsion),
    idealEdgeLength: () => (sparse ? length * 1.4 : length),
    nodeSeparation: huge ? 120 : 200,
    gravity: sparse ? 0.05 : tiny ? 0.15 : 0.25,
    gravityRange: tiny ? 5 : 3.8,
    numIter: huge ? 600 : heavy ? 1200 : 2000,
    padding: 50,
    quality: huge ? "draft" : "default",
    fit: true,
  } as unknown as LayoutOptions;
}

function arrange(cy: Core, arrangement: Arrangement, sparse: boolean) {
  const count = cy.nodes().length;
  if (count === 0) return;
  cy.resize();
  if (arrangement === "network") {
    cy.layout(networkLayout(count, sparse)).run();
    return;
  }
  cy.layout({
    name: "preset",
    positions: treePositions(cy),
    fit: false,
  } as unknown as LayoutOptions).run();
  frameTree(cy);
}

/**
 * Fits a tree only while its cards stay readable. A bigger one starts at its
 * roots, top left below the toolbar, and is panned from there.
 */
function frameTree(cy: Core) {
  cy.fit(undefined, CANVAS_PADDING);
  if (cy.zoom() >= READABLE_ZOOM) return;
  const box = cy.elements().boundingBox();
  cy.zoom(READABLE_ZOOM);
  cy.pan({
    x: CANVAS_PADDING - box.x1 * READABLE_ZOOM,
    y: TOOLBAR_HEIGHT - box.y1 * READABLE_ZOOM,
  });
}

export type GraphCanvasProps = GraphInput & {
  selectedId: string | null;
  onSelectNode: (node: GraphNode | null) => void;
  onExpandNode: (nodeId: string) => void;
  /** Details of the selection, over the canvas. */
  detail?: ReactNode;
};

function paint(cy: Core, palette: Palette, tree: boolean) {
  cy.style(buildStylesheet(palette, tree));
  cy.nodes().forEach((node) => {
    node.data("fill", palette[node.data("light") as Light]);
  });
}

export function GraphCanvas({
  selectedId,
  onSelectNode,
  onExpandNode,
  detail,
  ...input
}: GraphCanvasProps) {
  const t = useTranslations("graph");
  const [arrangement, setArrangement] = useState<Arrangement>("tree");
  const [query, setQuery] = useState("");
  const treeRef = useRef(true);
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const paletteRef = useRef<Palette | null>(null);
  const nodesRef = useRef<Map<string, GraphNode>>(new Map());
  const selectRef = useRef(onSelectNode);
  const expandRef = useRef(onExpandNode);
  const layoutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const laidOut = useRef(false);

  const {
    session,
    extraSessions,
    runs,
    expansions,
    layers,
    memoryView,
    focusMemories,
    topicOverlay,
    issueOverlay,
    planOverlay,
  } = input;

  const { nodes, elements } = useMemo(
    () =>
      buildGraph(
        {
          session,
          extraSessions,
          runs,
          expansions,
          layers,
          memoryView,
          focusMemories,
          topicOverlay,
          issueOverlay,
          planOverlay,
        },
        (type) => t(`type.${type}`),
        (type) => (t.has(`edge.${type}`) ? t(`edge.${type}`) : type),
      ),
    [
      t,
      session,
      extraSessions,
      runs,
      expansions,
      layers,
      memoryView,
      focusMemories,
      topicOverlay,
      issueOverlay,
      planOverlay,
    ],
  );

  useEffect(() => {
    nodesRef.current = nodes;
    selectRef.current = onSelectNode;
    expandRef.current = onExpandNode;
  });

  const sparse = !layers.trace;
  const families = useMemo(() => {
    const present = new Set<NodeFamily>();
    for (const node of nodes.values()) {
      present.add(nodeLight(node.type, node.props["status"]).family);
    }
    return FAMILIES.filter((family) => present.has(family));
  }, [nodes]);

  const needle = query.trim().toLowerCase();

  useEffect(() => {
    ensureFcose();
    if (!containerRef.current || cyRef.current) return;
    const palette = readPalette();
    paletteRef.current = palette;
    const cy = cytoscape({
      container: containerRef.current,
      elements: [],
      wheelSensitivity: 0.25,
      minZoom: 0.15,
      maxZoom: 1.6,
      style: buildStylesheet(palette, true),
    });

    cy.on("tap", "node", (event: EventObject) => {
      const node = nodesRef.current.get(String(event.target.id()));
      if (node) selectRef.current(node);
    });
    cy.on("dbltap", "node", (event: EventObject) => {
      expandRef.current(String(event.target.id()));
    });
    cy.on("tap", (event: EventObject) => {
      if (event.target === cy) selectRef.current(null);
    });
    cy.on("mouseover", "node", (event: EventObject) => {
      event.target.connectedEdges().addClass("highlighted");
    });
    cy.on("mouseout", "node", (event: EventObject) => {
      const node = event.target;
      if (!node.selected()) node.connectedEdges().removeClass("highlighted");
    });
    cyRef.current = cy;

    // Day and night switch through CSS variables, so the canvas repaints.
    const repaint = () => {
      const next = readPalette();
      paletteRef.current = next;
      paint(cy, next, treeRef.current);
    };
    const media = window.matchMedia("(prefers-color-scheme: light)");
    media.addEventListener("change", repaint);
    const observer = new MutationObserver(repaint);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    const resize = new ResizeObserver(() => cy.resize());
    resize.observe(containerRef.current);

    return () => {
      media.removeEventListener("change", repaint);
      observer.disconnect();
      resize.disconnect();
      cy.destroy();
      cyRef.current = null;
      laidOut.current = false;
    };
  }, []);

  useEffect(() => {
    const cy = cyRef.current;
    const palette = paletteRef.current;
    if (!cy || !palette) return;

    const incoming = new Set(
      elements.map((element) => String(element.data.id)),
    );
    const stale = cy.elements().filter((el) => !incoming.has(el.id()));
    const existing = new Set(cy.elements().map((el) => el.id()));
    const additions = elements
      .filter((element) => !existing.has(String(element.data.id)))
      .map((element) =>
        element.group === "nodes"
          ? {
              ...element,
              data: {
                ...element.data,
                fill: palette[element.data["light"] as Light],
              },
            }
          : element,
      );

    cy.batch(() => {
      if (stale.length > 0) stale.remove();
      if (additions.length > 0) cy.add(additions);
    });

    if (elements.length === 0) {
      laidOut.current = false;
      return;
    }

    if (layoutTimer.current) clearTimeout(layoutTimer.current);
    layoutTimer.current = setTimeout(
      () => {
        arrange(cy, arrangement, sparse);
        laidOut.current = true;
      },
      laidOut.current ? 400 : 0,
    );

    return () => {
      if (layoutTimer.current) clearTimeout(layoutTimer.current);
    };
  }, [elements, sparse, arrangement]);

  useEffect(() => {
    const cy = cyRef.current;
    const palette = paletteRef.current;
    const tree = arrangement === "tree";
    treeRef.current = tree;
    if (cy && palette) paint(cy, palette, tree);
  }, [arrangement]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements().removeClass("faded highlighted");
    cy.nodes().unselect();
    const target = selectedId ? cy.getElementById(selectedId) : cy.collection();
    if (!target.empty()) target.select();
    if (needle) {
      const matches = cy
        .nodes()
        .filter((node) => String(node.data("search")).includes(needle));
      cy.elements().not(matches).addClass("faded");
      return;
    }
    if (target.empty()) return;
    cy.elements().not(target.closedNeighborhood()).addClass("faded");
    target.connectedEdges().addClass("highlighted");
  }, [selectedId, elements, needle]);

  const matchCount = useMemo(() => {
    if (!needle) return 0;
    return elements.filter(
      (element) =>
        element.group === "nodes" &&
        String(element.data["search"]).includes(needle),
    ).length;
  }, [elements, needle]);

  const jumpToMatch = (event: KeyboardEvent<HTMLInputElement>) => {
    const cy = cyRef.current;
    if (event.key !== "Enter" || !cy || !needle) return;
    const first = cy
      .nodes()
      .filter((node) => String(node.data("search")).includes(needle))
      .first();
    if (first.empty()) return;
    cy.animate({
      center: { eles: first },
      zoom: Math.max(cy.zoom(), 1),
      duration: 300,
    });
    const node = nodesRef.current.get(first.id());
    if (node) selectRef.current(node);
  };

  const zoom = (factor: number) => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.zoom({
      level: cy.zoom() * factor,
      renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
    });
  };
  const fit = () => {
    const cy = cyRef.current;
    cy?.animate({ fit: { eles: cy.elements(), padding: 40 }, duration: 300 });
  };
  const relayout = () => {
    const cy = cyRef.current;
    if (cy) arrange(cy, arrangement, sparse);
  };

  return (
    <div className="relative h-[calc(100dvh-360px)] min-h-560 bg-surface">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute inset-x-12 top-12">
        <Row gap={8} className="flex-wrap">
          <div className="pointer-events-auto w-280">
            <SearchInput
              label={t("canvas.search")}
              placeholder={t("canvas.search")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={jumpToMatch}
            />
          </div>
          {needle && <Hint>{t("canvas.matches", { count: matchCount })}</Hint>}
          <Spacer />
          <div className="pointer-events-auto rounded-control border border-line bg-lit p-2">
            <Segmented
              aria-label={t("canvas.arrangement")}
              value={arrangement}
              onChange={setArrangement}
              options={[
                { value: "tree" as const, label: t("canvas.tree") },
                { value: "network" as const, label: t("canvas.network") },
              ]}
            />
          </div>
          <div className="pointer-events-auto rounded-control border border-line bg-lit p-2">
            <Row gap={2}>
              <Button size={32} variant="ghost" onClick={() => zoom(1.25)}>
                {t("canvas.zoom_in")}
              </Button>
              <Button size={32} variant="ghost" onClick={() => zoom(0.8)}>
                {t("canvas.zoom_out")}
              </Button>
              <Button size={32} variant="ghost" onClick={fit}>
                {t("canvas.fit")}
              </Button>
              <Button size={32} variant="ghost" onClick={relayout}>
                {t("canvas.relayout")}
              </Button>
            </Row>
          </div>
        </Row>
      </div>
      {elements.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Hint>{t("canvas.empty")}</Hint>
        </div>
      )}
      <div className="pointer-events-none absolute bottom-10 left-12 flex flex-wrap items-center gap-12">
        <GraphLegend families={families} />
        <span className="text-12 text-meta">{t("canvas.help")}</span>
      </div>
      {detail && (
        <div className="absolute top-64 right-12 bottom-12 w-[min(380px,calc(100%-24px))] overflow-y-auto rounded-panel border border-line-strong bg-surface shadow-lit">
          {detail}
        </div>
      )}
    </div>
  );
}
