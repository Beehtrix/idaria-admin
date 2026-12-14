import type { ElementDefinition } from "cytoscape";

import { nodeLight } from "./graph-style";
import {
  type Expansion,
  type GraphLayers,
  type GraphNode,
  type IssueOverlay,
  type MemoryView,
  nodeLabel,
  type NodeType,
  type PlanOverlay,
  type RunTraceView,
  type SessionView,
  type TopicOverlay,
  TRACE_TYPES,
} from "./graph-types";

const ENTITY_TYPES: ReadonlySet<NodeType> = new Set<NodeType>([
  "OdooEntity",
  "ConfluencePage",
]);

const FOCUS_KEEP: ReadonlySet<NodeType> = new Set<NodeType>([
  "Topic",
  "Inconsistency",
  "MergeCandidate",
  "ExcerptMergeCandidate",
]);

export type GraphInput = {
  session: SessionView | null;
  extraSessions: readonly SessionView[];
  runs: Record<string, RunTraceView>;
  expansions: readonly Expansion[];
  layers: GraphLayers;
  memoryView: MemoryView | null;
  focusMemories: boolean;
  topicOverlay: TopicOverlay | null;
  issueOverlay: IssueOverlay | null;
  planOverlay: PlanOverlay | null;
};

export type BuiltGraph = {
  nodes: Map<string, GraphNode>;
  elements: ElementDefinition[];
};

class GraphBuilder {
  readonly nodes = new Map<string, GraphNode>();
  readonly edges = new Map<string, ElementDefinition>();
  /** Better titles than the node's own props can give. */
  readonly titles = new Map<string, string>();

  addNode(node: GraphNode) {
    if (!this.nodes.has(node.id)) this.nodes.set(node.id, node);
  }

  addEdge(
    source: string,
    target: string,
    label: string,
    extra: Record<string, unknown> = {},
  ) {
    const id = `${source}__${target}__${label}`;
    if (this.edges.has(id)) return;
    this.edges.set(id, {
      group: "edges",
      data: { id, source, target, label, ...extra },
    });
  }

  connected(): Set<string> {
    const ids = new Set<string>();
    for (const edge of this.edges.values()) {
      const data = edge.data as { source: string; target: string };
      ids.add(data.source);
      ids.add(data.target);
    }
    return ids;
  }
}

function addEntities(
  builder: GraphBuilder,
  turnId: string,
  entities: readonly GraphNode[],
  layers: GraphLayers,
) {
  for (const entity of entities) {
    if (layers.entities || entity.type === "User") builder.addNode(entity);
    if (layers.mentions && builder.nodes.has(entity.id)) {
      builder.addEdge(turnId, entity.id, "MENTIONS");
    }
  }
}

function addSessions(builder: GraphBuilder, input: GraphInput) {
  const { layers } = input;
  const all = [
    ...(input.session ? [input.session] : []),
    ...input.extraSessions,
  ];

  for (const view of all) {
    builder.addNode(view.session);
    const question = view.turns[0]?.turn.props["userMessage"];
    if (typeof question === "string" && question.trim()) {
      builder.titles.set(view.session.id, question.trim());
    }
    if (view.user) {
      builder.addNode(view.user);
      builder.addEdge(view.user.id, view.session.id, "TRIGGERED");
    }
    for (const { turn, entities } of view.turns) {
      builder.addNode(turn);
      builder.addEdge(view.session.id, turn.id, "HAS_TURN");
      addEntities(builder, turn.id, entities, layers);
    }
  }
}

function turnSessions(input: GraphInput): Map<string, string> {
  const map = new Map<string, string>();
  for (const view of [
    ...(input.session ? [input.session] : []),
    ...input.extraSessions,
  ]) {
    for (const { turn } of view.turns) map.set(turn.id, view.session.id);
  }
  return map;
}

function addRuns(builder: GraphBuilder, input: GraphInput) {
  const { layers } = input;
  const sessions = turnSessions(input);

  for (const [turnId, run] of Object.entries(input.runs)) {
    const sessionId = sessions.get(turnId);
    if (run.user) builder.addNode(run.user);

    if (layers.trace) {
      builder.addNode(run.run);
      builder.addEdge(turnId, run.run.id, "RAN");
      if (run.user) builder.addEdge(run.user.id, run.run.id, "TRIGGERED");
    } else if (run.user && sessionId) {
      builder.addEdge(run.user.id, sessionId, "TRIGGERED");
    }

    const produced = (tool: GraphNode, entity: GraphNode) => {
      if (!layers.entities && entity.type !== "User") return;
      builder.addNode(entity);
      if (layers.trace) builder.addEdge(tool.id, entity.id, "PRODUCED");
      else builder.addEdge(turnId, entity.id, "PRODUCED");
    };

    for (const call of run.agentToolCalls) {
      if (layers.trace) {
        builder.addNode(call.node);
        builder.addEdge(run.run.id, call.node.id, "CALLED");
      }
      for (const entity of call.producedEntities) produced(call.node, entity);
    }
    for (const invocation of run.agentInvocations) {
      if (layers.trace) {
        builder.addNode(invocation.node);
        builder.addEdge(run.run.id, invocation.node.id, "INVOKED");
      }
      for (const call of invocation.toolCalls) {
        if (layers.trace) {
          builder.addNode(call.node);
          builder.addEdge(invocation.node.id, call.node.id, "CALLED");
        }
        for (const entity of call.producedEntities) produced(call.node, entity);
      }
    }
  }
}

function addExpansions(builder: GraphBuilder, input: GraphInput) {
  const { layers } = input;
  if (!layers.crossRefs) return;
  for (const { source, neighbors } of input.expansions) {
    for (const neighbor of neighbors) {
      const hidden = TRACE_TYPES.has(neighbor.type) && neighbor.type !== "Turn";
      if (hidden && !layers.trace) continue;
      if (ENTITY_TYPES.has(neighbor.type) && !layers.entities) continue;
      builder.addNode(neighbor);
      builder.addEdge(source, neighbor.id, "RELATED");
    }
  }
}

/** Memories first: the overlays below attach their edges to them. */
function addMemories(builder: GraphBuilder, input: GraphInput): Set<string> {
  const members = new Set<string>();
  const { memoryView } = input;
  if (!memoryView || !(input.layers.memories || input.focusMemories)) {
    return members;
  }
  for (const memory of memoryView.memories) {
    for (const node of [memory.node, ...memory.level1, ...memory.level2]) {
      builder.addNode(node);
      members.add(node.id);
    }
  }
  for (const edge of memoryView.edges) {
    if (builder.nodes.has(edge.from) && builder.nodes.has(edge.to)) {
      builder.addEdge(edge.from, edge.to, edge.type);
    }
  }
  return members;
}

function addTopics(builder: GraphBuilder, input: GraphInput) {
  const { topicOverlay } = input;
  if (!topicOverlay || !input.layers.topics) return;
  for (const topic of topicOverlay.topics) builder.addNode(topic);
  const memoryTopic = new Map<string, string>();
  for (const edge of topicOverlay.edges) {
    memoryTopic.set(edge.from, edge.to);
    if (builder.nodes.has(edge.from)) {
      builder.addEdge(edge.from, edge.to, "HAS_TOPIC");
    }
  }
  // Excerpts belong to the topic of their memory. The schema does not store
  // that, so the edge is inferred and drawn weaker.
  for (const edge of [...builder.edges.values()]) {
    const data = edge.data as { source: string; target: string; label: string };
    if (data.label !== "EXCERPT_OF") continue;
    const topicId = memoryTopic.get(data.target);
    if (topicId && builder.nodes.has(topicId)) {
      builder.addEdge(data.source, topicId, "HAS_TOPIC_INDIRECT");
    }
  }
}

function addIssues(builder: GraphBuilder, input: GraphInput) {
  const { issueOverlay } = input;
  if (!issueOverlay || !input.layers.issues) return;
  for (const node of [
    ...issueOverlay.inconsistencies,
    ...issueOverlay.mergeCandidates,
    ...issueOverlay.excerptMergeCandidates,
  ]) {
    builder.addNode(node);
  }
  for (const edge of issueOverlay.edges) {
    if (builder.nodes.has(edge.to)) {
      builder.addEdge(edge.from, edge.to, edge.type);
    }
  }
}

function addPlans(builder: GraphBuilder, input: GraphInput) {
  const { planOverlay } = input;
  if (!planOverlay || !input.layers.plans) return;
  for (const { plan, steps } of planOverlay.plans) {
    builder.addNode(plan);
    const byRawId = new Map<string, string>();
    for (const step of steps) {
      const raw = step.props["stepId"];
      if (typeof raw === "string") byRawId.set(raw, step.id);
    }
    for (const step of steps) {
      builder.addNode(step);
      builder.addEdge(step.id, plan.id, "STEP_OF");
      const dependencies = step.props["dependsOn"];
      const targets = Array.isArray(dependencies) ? dependencies : [];
      targets
        .map((dependency) => byRawId.get(String(dependency)))
        .filter((target): target is string => target !== undefined)
        .forEach((target) => builder.addEdge(step.id, target, "DEPENDS_ON"));
    }
  }
}

/** Isolated entities carry no meaning in the current view. */
function pruneIsolated(builder: GraphBuilder, layers: GraphLayers) {
  if (layers.mentions) return;
  const connected = builder.connected();
  for (const [id, node] of [...builder.nodes]) {
    if (ENTITY_TYPES.has(node.type) && !connected.has(id)) {
      builder.nodes.delete(id);
    }
  }
}

function pruneToMemories(
  builder: GraphBuilder,
  input: GraphInput,
  members: Set<string>,
) {
  if (!input.focusMemories || !input.memoryView) return;
  for (const [id, node] of [...builder.nodes]) {
    if (!members.has(id) && !FOCUS_KEEP.has(node.type)) {
      builder.nodes.delete(id);
    }
  }
}

const TITLE_MAX = 34;
const MIN_WIDTH = 132;
const MAX_WIDTH = 216;
const CHAR_WIDTH = 6.4;
const CARD_PADDING = 28;

function clipTitle(title: string): string {
  const clean = title.replace(/\s+/g, " ").trim();
  return clean.length > TITLE_MAX
    ? `${clean.slice(0, TITLE_MAX - 1).trimEnd()}…`
    : clean;
}

export function buildGraph(
  input: GraphInput,
  kindLabel: (type: NodeType) => string,
  edgeVerb: (type: string) => string,
): BuiltGraph {
  const builder = new GraphBuilder();
  addSessions(builder, input);
  addRuns(builder, input);
  addExpansions(builder, input);
  const members = addMemories(builder, input);
  addTopics(builder, input);
  addIssues(builder, input);
  pruneIsolated(builder, input.layers);
  addPlans(builder, input);
  pruneToMemories(builder, input, members);

  const elements: ElementDefinition[] = [];
  for (const node of builder.nodes.values()) {
    const { family, light } = nodeLight(node.type, node.props["status"]);
    const kind = kindLabel(node.type);
    const title = clipTitle(builder.titles.get(node.id) ?? nodeLabel(node));
    elements.push({
      group: "nodes",
      data: {
        id: node.id,
        type: node.type,
        label: `${kind}\n${title}`,
        search: `${kind} ${title}`.toLowerCase(),
        family,
        light,
        width: Math.round(
          Math.min(
            MAX_WIDTH,
            Math.max(
              MIN_WIDTH,
              Math.max(title.length, kind.length) * CHAR_WIDTH + CARD_PADDING,
            ),
          ),
        ),
      },
    });
  }
  for (const edge of builder.edges.values()) {
    const data = edge.data as { source: string; target: string; label: string };
    if (builder.nodes.has(data.source) && builder.nodes.has(data.target)) {
      elements.push({
        ...edge,
        data: { ...edge.data, verb: edgeVerb(data.label) },
      });
    }
  }
  return { nodes: builder.nodes, elements };
}
