export type NodeType =
  | "Session"
  | "Turn"
  | "OdooEntity"
  | "ConfluencePage"
  | "PluginEntity"
  | "User"
  | "ChannelIdentity"
  | "Run"
  | "AgentInvocation"
  | "ToolCall"
  | "Fact"
  | "MemorableKnowledge"
  | "PalaiaExcerpt"
  | "Inconsistency"
  | "MergeCandidate"
  | "ExcerptMergeCandidate"
  | "Topic"
  | "Plan"
  | "PlanStep";

export type Tier = "HOT" | "WARM" | "COLD";
export type EntryType = "memory" | "process" | "task";

export type GraphNode = {
  id: string;
  type: NodeType;
  props: Record<string, unknown>;
  entryType?: EntryType;
  tier?: Tier;
  accessedAt?: string | null;
  accessCount?: number;
  decayScore?: number;
  manuallyAuthored?: boolean;
  significance?: number | null;
};

export type SessionSummary = {
  id: string;
  scope: string;
  turnCount: number;
  firstAt: string;
  lastAt: string;
};

export type SessionTurn = { turn: GraphNode; entities: GraphNode[] };

export type SessionView = {
  session: GraphNode;
  turns: SessionTurn[];
  user?: GraphNode;
};

export type RunToolCallView = {
  node: GraphNode;
  producedEntities: GraphNode[];
};

export type RunAgentInvocationView = {
  node: GraphNode;
  toolCalls: RunToolCallView[];
};

export type RunTraceView = {
  turn: GraphNode;
  run: GraphNode;
  user?: GraphNode;
  agentToolCalls: RunToolCallView[];
  agentInvocations: RunAgentInvocationView[];
};

export type GraphStats = {
  nodes: number;
  edges: number;
  byNodeType: Record<string, number>;
  byEdgeType: Record<string, number>;
};

export type MemoryWithAncestors = {
  node: GraphNode;
  level1: GraphNode[];
  level2: GraphNode[];
};

export type MemoryView = {
  scope: string;
  memories: MemoryWithAncestors[];
  edges: { from: string; to: string; type: string }[];
};

export type TopicOverlay = {
  topics: GraphNode[];
  edges: { from: string; to: string }[];
};

export type IssueOverlay = {
  inconsistencies: GraphNode[];
  mergeCandidates: GraphNode[];
  excerptMergeCandidates: GraphNode[];
  edges: { from: string; to: string; type: string }[];
};

export type PlanOverlay = {
  scope: string;
  plans: { plan: GraphNode; steps: GraphNode[] }[];
};

export type GraphLayers = {
  entities: boolean;
  crossRefs: boolean;
  mentions: boolean;
  trace: boolean;
  memories: boolean;
  topics: boolean;
  issues: boolean;
  plans: boolean;
};

export const DEFAULT_LAYERS: GraphLayers = {
  entities: true,
  crossRefs: true,
  mentions: true,
  trace: false,
  memories: true,
  topics: false,
  issues: false,
  plans: false,
};

export type Expansion = { source: string; neighbors: GraphNode[] };

export const TRACE_TYPES: ReadonlySet<NodeType> = new Set<NodeType>([
  "Turn",
  "Run",
  "AgentInvocation",
  "ToolCall",
]);

function clipped(value: unknown, length: number): string {
  const text = String(value ?? "");
  return text.length > length ? `${text.slice(0, length)}…` : text;
}

/** Short name of a node, for the canvas and for lists. */
export function nodeLabel(node: GraphNode): string {
  const { props } = node;
  const display =
    props["displayName"] ?? props["agentName"] ?? props["toolName"];
  if (display !== undefined) return String(display);
  switch (node.type) {
    case "Turn":
      return clipped(props["userMessage"], 40) || "Turn";
    case "Session":
      return String(props["scope"] ?? node.id);
    case "User":
      return String(props["userId"] ?? node.id);
    case "Run":
      return `Run · ${String(props["status"] ?? "")}`;
    case "PalaiaExcerpt":
      return clipped(props["text"], 40) || "Excerpt";
    case "MemorableKnowledge":
      return clipped(props["summary"], 40) || "Memory";
    case "Topic": {
      const count = props["member_count"];
      const suffix = typeof count === "number" ? ` (${String(count)})` : "";
      return `${clipped(props["name"], 40)}${suffix}` || "Topic";
    }
    case "Inconsistency":
      return clipped(props["summary"], 36) || "Inconsistency";
    case "MergeCandidate":
    case "ExcerptMergeCandidate": {
      const cosine = props["cosine_sim"];
      return typeof cosine === "number" ? cosine.toFixed(2) : "?";
    }
    case "Plan":
      return String(props["strategy"] ?? "Plan");
    case "PlanStep": {
      const order = props["order"];
      const prefix = typeof order === "number" ? `${String(order + 1)}. ` : "";
      return `${prefix}${clipped(props["goal"], 36)}` || "Step";
    }
    default:
      return node.id;
  }
}

/** Runs at most `concurrency` tasks at once. */
export function createLimiter(concurrency: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  const next = () => {
    if (active < concurrency) queue.shift()?.();
  };
  return <T>(task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const run = () => {
        active += 1;
        void task()
          .then(resolve, reject)
          .finally(() => {
            active -= 1;
            next();
          });
      };
      if (active < concurrency) run();
      else queue.push(run);
    });
}
