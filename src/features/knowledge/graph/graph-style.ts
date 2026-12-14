import type { StylesheetJson } from "cytoscape";

import type { NodeType } from "./graph-types";

/**
 * Canvas look. Nothing here is a hex value: `readPalette` takes every colour
 * from the CSS variables, so day and night follow the tokens.
 *
 * Every node is a card that names its kind and content, because shapes alone
 * explained nothing. The family sets the surface, hierarchy is light, and
 * colour only marks a status: conflicts, duplicates, failed or finished steps.
 */
export type Light =
  "ink" | "text" | "meta" | "dim" | "danger" | "warning" | "success";

export type NodeFamily = "chat" | "knowledge" | "entity" | "plan" | "issue";

export type NodeLook = { family: NodeFamily; light: Light };

const LOOK: Record<NodeType, NodeLook> = {
  User: { family: "entity", light: "ink" },
  ChannelIdentity: { family: "entity", light: "meta" },
  OdooEntity: { family: "entity", light: "meta" },
  ConfluencePage: { family: "entity", light: "meta" },
  PluginEntity: { family: "entity", light: "meta" },
  Session: { family: "chat", light: "ink" },
  Turn: { family: "chat", light: "meta" },
  Run: { family: "chat", light: "dim" },
  AgentInvocation: { family: "chat", light: "dim" },
  ToolCall: { family: "chat", light: "dim" },
  Topic: { family: "knowledge", light: "ink" },
  MemorableKnowledge: { family: "knowledge", light: "text" },
  PalaiaExcerpt: { family: "knowledge", light: "meta" },
  Fact: { family: "knowledge", light: "meta" },
  Plan: { family: "plan", light: "ink" },
  PlanStep: { family: "plan", light: "meta" },
  Inconsistency: { family: "issue", light: "danger" },
  MergeCandidate: { family: "issue", light: "warning" },
  ExcerptMergeCandidate: { family: "issue", light: "warning" },
};

const STEP_LIGHT: Record<string, Light> = {
  done: "success",
  failed: "danger",
  in_progress: "ink",
  skipped: "dim",
};

export function nodeLight(type: NodeType, status: unknown): NodeLook {
  const base = LOOK[type] ?? { family: "entity", light: "dim" };
  if (type !== "PlanStep" || typeof status !== "string") return base;
  return { ...base, light: STEP_LIGHT[status] ?? base.light };
}

export type Palette = Record<
  Light | "line" | "lineStrong" | "surface" | "lit",
  string
> & {
  font: string;
};

function token(styles: CSSStyleDeclaration, name: string): string {
  return styles.getPropertyValue(name).trim();
}

export function readPalette(): Palette {
  const styles = getComputedStyle(document.documentElement);
  return {
    ink: token(styles, "--ink"),
    text: token(styles, "--text"),
    meta: token(styles, "--meta"),
    dim: token(styles, "--dim"),
    danger: token(styles, "--status-danger"),
    warning: token(styles, "--status-warning"),
    success: token(styles, "--status-success"),
    line: token(styles, "--line"),
    lineStrong: token(styles, "--line-strong"),
    surface: token(styles, "--surface"),
    lit: token(styles, "--lit"),
    font: getComputedStyle(document.body).fontFamily,
  };
}

type EdgeRule = {
  labels: readonly string[];
  light: keyof Palette;
  width: number;
  style?: "solid" | "dashed" | "dotted";
  opacity: number;
};

const EDGE_RULES: readonly EdgeRule[] = [
  {
    labels: ["PRODUCED", "TRIGGERED"],
    light: "meta",
    width: 1.5,
    opacity: 0.9,
  },
  {
    labels: ["RELATED"],
    light: "meta",
    width: 1.2,
    style: "dashed",
    opacity: 0.8,
  },
  {
    labels: ["MENTIONS"],
    light: "lineStrong",
    width: 1,
    style: "dotted",
    opacity: 0.7,
  },
  {
    labels: [
      "DERIVED_FROM",
      "EXCERPT_OF",
      "INVOLVED",
      "REQUIRES",
      "IN_SESSION",
    ],
    light: "text",
    width: 1.4,
    opacity: 0.9,
  },
  {
    labels: ["HAS_TURN", "RAN", "INVOKED", "CALLED"],
    light: "lineStrong",
    width: 1,
    opacity: 0.8,
  },
  { labels: ["HAS_TOPIC"], light: "text", width: 1.2, opacity: 0.8 },
  {
    labels: ["HAS_TOPIC_INDIRECT"],
    light: "meta",
    width: 1,
    style: "dotted",
    opacity: 0.6,
  },
  {
    labels: ["CONFLICTS_WITH"],
    light: "danger",
    width: 1.4,
    style: "dashed",
    opacity: 0.9,
  },
  {
    labels: ["DUPLICATE_OF", "DUPLICATE_EXCERPT_OF"],
    light: "warning",
    width: 1.4,
    style: "dashed",
    opacity: 0.9,
  },
  {
    labels: ["STEP_OF"],
    light: "meta",
    width: 1,
    style: "dotted",
    opacity: 0.6,
  },
  { labels: ["DEPENDS_ON"], light: "ink", width: 1.6, opacity: 0.9 },
];

function selector(labels: readonly string[]): string {
  return labels.map((label) => `edge[label = "${label}"]`).join(", ");
}

export function buildStylesheet(
  palette: Palette,
  tree: boolean,
): StylesheetJson {
  return [
    {
      selector: "node",
      style: {
        shape: "round-rectangle",
        "corner-radius": 8,
        "background-color": palette.surface,
        label: "data(label)",
        color: palette.text,
        "font-size": 11,
        "font-family": palette.font,
        "line-height": 1.35,
        "text-valign": "center",
        "text-halign": "center",
        "text-wrap": "wrap",
        "text-max-width": "196px",
        "min-zoomed-font-size": 7,
        "border-width": 1,
        "border-color": "data(fill)",
        width: "data(width)",
        height: 52,
      },
    },
    {
      selector: 'node[family = "knowledge"]',
      style: { "background-color": palette.lit, color: palette.ink },
    },
    {
      selector: 'node[family = "entity"]',
      style: { "background-opacity": 0, "border-style": "dashed" },
    },
    {
      selector: 'node[family = "issue"]',
      style: { color: palette.ink, "border-width": 2 },
    },
    {
      selector: "node:selected",
      style: {
        "border-color": palette.ink,
        "border-width": 2,
        "border-style": "solid",
        color: palette.ink,
      },
    },
    { selector: "node.faded", style: { opacity: 0.18 } },
    {
      selector: "edge",
      style: {
        width: 1,
        "line-color": palette.lineStrong,
        "target-arrow-color": palette.lineStrong,
        "target-arrow-shape": "triangle",
        "arrow-scale": 0.7,
        ...(tree
          ? {
              "curve-style": "taxi",
              "taxi-direction": "rightward",
              "taxi-turn": "50%",
            }
          : { "curve-style": "bezier" }),
        "font-size": 10,
        "font-family": palette.font,
        color: palette.ink,
        "text-background-color": palette.surface,
        "text-background-opacity": 1,
        "text-background-padding": "3px",
      },
    },
    ...EDGE_RULES.map((rule) => ({
      selector: selector(rule.labels),
      style: {
        "line-color": palette[rule.light],
        "target-arrow-color": palette[rule.light],
        "line-style": rule.style ?? "solid",
        width: rule.width,
        opacity: rule.opacity,
      },
    })),
    { selector: "edge.faded", style: { opacity: 0.06 } },
    {
      selector: "edge.highlighted",
      style: {
        "line-color": palette.ink,
        "target-arrow-color": palette.ink,
        label: "data(verb)",
        width: 1.5,
        opacity: 1,
      },
    },
  ] as StylesheetJson;
}
