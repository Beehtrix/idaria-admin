import { agentForToolName, type AgentMeta } from "@/lib/core/agent-mapping";
import type {
  ChatSession,
  HelperEvent,
  Message,
  PrivacyReceipt,
  PromptMaskedSpanInfo,
  ToolEvent,
} from "@/lib/core/chat-sessions";

/** Why a turn ended without an answer. Kept beside the folded error text. */
export type TurnError = {
  /** `model`: the provider call failed, cause unknown to the UI (core stage). */
  kind: "aborted" | "auth" | "model" | "rate_limit" | "overloaded" | "generic";
  /** The text the fold appended to `content`, without the partial answer. */
  text: string;
  supportId?: string;
};

export type ChatMessage = Message & { turnError?: TurnError };

export const STEER_MAX_LENGTH = 4000;

/** The composer text once a steer the turn did not apply comes back: the
 *  steer first, then whatever was typed since. */
export function withReturnedSteer(current: string, steer: string): string {
  return current.trim() ? `${steer}\n\n${current}` : steer;
}
export const RENAME_MAX_LENGTH = 120;
export const SUMMARY_MAX_LENGTH = 2000;
export const RATIONALE_MAX_LENGTH = 10_000;
export const TERM_MAX_LENGTH = 200;
export const STUCK_AFTER_MS = 30_000;
export const VERY_SLOW_MS = 60_000;
/** The title core gives a chat nobody named yet. Localized for display. */
export const DEFAULT_TITLE = "Neuer Chat";

/**
 * Prefix of the synthetic user message an MCP form rides back on. Must stay
 * byte-identical to `MCP_INPUT_REPLY_PREFIX` in the orchestrator.
 */
export const MCP_INPUT_REPLY_PREFIX = "__mcp_input_reply__";

export function formatMcpInputReply(
  correlationId: string,
  inputResponses: Record<string, string>,
): string {
  return `${MCP_INPUT_REPLY_PREFIX} ${JSON.stringify({
    correlationId,
    inputResponses,
  })}`;
}

export function isMcpInputReply(content: string): boolean {
  return content.startsWith(MCP_INPUT_REPLY_PREFIX);
}

function truncate(value: string, max: number): string {
  const single = value.replace(/\s+/g, " ").trim();
  if (single.length <= max) return single;
  return `${single.slice(0, max - 1)}…`;
}

/** One-line preview of a tool input: question, first string, then JSON. */
export function previewInput(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  if (typeof input === "string") return truncate(input, 80);
  if (typeof input !== "object") return truncate(String(input), 80);
  const record = input as Record<string, unknown>;
  const question = record["question"];
  if (typeof question === "string" && question.length > 0) {
    return truncate(question, 80);
  }
  const first = Object.values(record).find(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  if (first) return truncate(first, 80);
  return truncate(JSON.stringify(record) ?? "", 80);
}

/** `find_entity: name~"Müller" model=hr.employee` for graph queries. */
export function summarizeGraphInput(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  const record = input as Record<string, unknown>;
  const query = record["query"];
  if (typeof query !== "string" || !query) return null;
  const bits: string[] = [];
  const name = record["name_contains"];
  const model = record["model"];
  const scope = record["scope"];
  const limit = record["limit"];
  if (typeof name === "string") bits.push(`name~"${truncate(name, 30)}"`);
  if (typeof model === "string") bits.push(`model=${model}`);
  if (typeof scope === "string") bits.push(`scope=${truncate(scope, 24)}`);
  if (typeof limit === "number") bits.push(`limit=${limit}`);
  return bits.length > 0 ? `${query}: ${bits.join(" ")}` : query;
}

export function toolSummary(tool: ToolEvent): string | null {
  const graph =
    tool.name === "query_knowledge_graph"
      ? summarizeGraphInput(tool.input)
      : null;
  return graph ?? previewInput(tool.input);
}

const NUDGE_BLOCK =
  /<nudge\s+id="[^"]+">\s*<text>[\s\S]*?<\/text>(?:\s*<cta\s+label="[^"]+"\s+tool="[^"]+">\s*[\s\S]*?\s*<\/cta>)?\s*<\/nudge>/;

/** Drops the inline `<nudge>` block; nudges render from their own events. */
export function stripNudgeBlock(content: string): string {
  if (!content.includes("<nudge ")) return content;
  return content
    .replace(NUDGE_BLOCK, "")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd();
}

export type McpAuthRequired = {
  serverId: string;
  server: string;
  host?: string;
  needsClient: boolean;
};

const MCP_AUTH_BLOCK =
  /<mcp-auth-required\b([^>]*?)\/?>(?:<\/mcp-auth-required>)?/;

function decodeXml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&");
}

function xmlAttr(attrs: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(attrs);
  return match?.[1] !== undefined ? decodeXml(match[1]) : undefined;
}

/** Lifts the machine block out of a tool result or an answer. */
export function parseMcpAuthRequired(content: string): {
  cleaned: string;
  auth: McpAuthRequired | null;
} {
  const match = content.includes("<mcp-auth-required")
    ? MCP_AUTH_BLOCK.exec(content)
    : null;
  if (!match) return { cleaned: content, auth: null };
  const attrs = match[1] ?? "";
  const serverId = xmlAttr(attrs, "serverId");
  const server = xmlAttr(attrs, "server");
  if (!serverId || !server) return { cleaned: content, auth: null };
  const cleaned = content
    .replace(MCP_AUTH_BLOCK, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const host = xmlAttr(attrs, "host");
  return {
    cleaned,
    auth: {
      serverId,
      server,
      ...(host ? { host } : {}),
      needsClient: xmlAttr(attrs, "needsClient") === "true",
    },
  };
}

/** One card per server, from direct tool results and the answer prose. */
export function collectMcpAuth(
  tools: readonly ToolEvent[],
  content: string,
): McpAuthRequired[] {
  const byServer = new Map<string, McpAuthRequired>();
  const texts = [...tools.map((tool) => tool.output), content];
  for (const text of texts) {
    const auth = text ? parseMcpAuthRequired(text).auth : null;
    if (auth && !byServer.has(auth.serverId)) byServer.set(auth.serverId, auth);
  }
  return [...byServer.values()];
}

export type TaskSeed = {
  taskId: string;
  tool: string;
  kind: string;
  phase: string;
};

/** The seed of a `<tool>_start` result. Refusals yield `null`. */
export function parseTaskStart(tool: ToolEvent): TaskSeed | null {
  const output = tool.output?.trim();
  if (!tool.name.endsWith("_start") || !output?.startsWith("{")) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    return null;
  }
  const record = (parsed ?? {}) as Record<string, unknown>;
  const taskId = record["taskId"];
  if (record["status"] !== "task_started") return null;
  if (typeof taskId !== "string" || taskId.length === 0) return null;
  return {
    taskId,
    tool: typeof record["tool"] === "string" ? record["tool"] : tool.name,
    kind: typeof record["kind"] === "string" ? record["kind"] : "",
    phase: typeof record["phase"] === "string" ? record["phase"] : "queued",
  };
}

export function taskLabel(toolName: string): string {
  const base = toolName.replace(/_start$/, "").replace(/^ask_/, "");
  return base.length > 0 ? base.replace(/_/g, " ") : toolName;
}

export type SubRow =
  | { kind: "iteration"; at: number; iteration: number }
  | {
      kind: "call";
      at: number;
      id: string;
      name: string;
      input?: unknown;
      result?: { output: string; durationMs: number; isError: boolean };
    };

/** Pairs each sub call with its result, iterations stay interleaved. */
export function subRows(events: readonly HelperEvent[]): SubRow[] {
  const rows: SubRow[] = [];
  const open = new Map<string, Extract<SubRow, { kind: "call" }>>();
  for (const event of events) {
    if (event.kind === "iteration") {
      rows.push({
        kind: "iteration",
        at: event.at,
        iteration: event.iteration ?? 0,
      });
    } else if (event.kind === "tool_use") {
      const id = event.id ?? `anon-${event.at}`;
      const row: Extract<SubRow, { kind: "call" }> = {
        kind: "call",
        at: event.at,
        id,
        name: event.name ?? "?",
        input: event.input,
      };
      rows.push(row);
      open.set(id, row);
    } else {
      const row = open.get(event.id ?? "");
      if (row) {
        row.result = {
          output: event.output ?? "",
          durationMs: event.durationMs ?? 0,
          isError: event.isError ?? false,
        };
        open.delete(event.id ?? "");
      }
    }
  }
  return rows;
}

/** The nearest typed question above an answer, if it can be re-asked. */
export function resizableQuestionFor(
  messages: readonly Message[],
  index: number,
): string | undefined {
  for (let i = index - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message || message.role !== "user") continue;
    const previous = messages[i - 1];
    const clickedCard =
      previous?.role === "assistant" &&
      (previous.pendingClarifyingQuestion !== undefined ||
        previous.pendingMcpInput !== undefined ||
        (previous.followUpOptions?.some(
          (option) => option.prompt === message.content,
        ) ??
          false));
    const text = message.content.trim();
    return clickedCard || text.length === 0 ? undefined : text;
  }
  return undefined;
}

export function latestMessageWith<T>(
  messages: readonly Message[],
  pick: (message: Message) => T | undefined,
): T | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    const value = message ? pick(message) : undefined;
    if (value !== undefined) return value;
  }
  return undefined;
}

export type AgentUsage = {
  agent: AgentMeta;
  count: number;
  toolNames: Set<string>;
};

export function aggregateAgents(session: ChatSession): AgentUsage[] {
  const usage = new Map<string, AgentUsage>();
  const tools = session.messages.flatMap((message) => message.tools ?? []);
  for (const tool of tools) {
    const agent = tool.agent ?? agentForToolName(tool.name);
    const row = agent ? usage.get(agent.id) : undefined;
    if (row) {
      row.count += 1;
      row.toolNames.add(tool.name);
    } else if (agent) {
      usage.set(agent.id, {
        agent,
        count: 1,
        toolNames: new Set([tool.name]),
      });
    }
  }
  return [...usage.values()].sort((a, b) => b.count - a.count);
}

export type AgentCall = { tool: ToolEvent; messageStartedAt: number };

export function collectCalls(
  session: ChatSession,
  toolNames: ReadonlySet<string>,
): AgentCall[] {
  return session.messages.flatMap((message) =>
    (message.tools ?? [])
      .filter((tool) => toolNames.has(tool.name))
      .map((tool) => ({ tool, messageStartedAt: message.startedAt })),
  );
}

export type TraceEntry = {
  name: string;
  input?: unknown;
  output?: string;
  isError?: boolean;
};

/** Same key as `normalizeKey` in the orchestrator's Direct Line. */
function consultedKey(value: string): string {
  const last = value.split(/[./]/).pop() ?? value;
  const plain = last.replace(/^(?:ask|consult|query|invoke|agent)[-_]/i, "");
  return plain.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Index of every top-level and nested call, keyed for consulted entries. */
export function traceIndex(tools: readonly ToolEvent[]) {
  const byKey = new Map<string, TraceEntry[]>();
  const push = (entry: TraceEntry) => {
    const key = consultedKey(entry.name);
    byKey.set(key, [...(byKey.get(key) ?? []), entry]);
  };
  for (const tool of tools) {
    push(tool);
    for (const row of subRows(tool.subEvents ?? [])) {
      if (row.kind === "call") {
        push({
          name: row.name,
          input: row.input,
          output: row.result?.output,
          isError: row.result?.isError,
        });
      }
    }
  }
  return (name: string): TraceEntry | undefined => {
    const key = consultedKey(name);
    const [first, ...rest] = byKey.get(key) ?? [];
    byKey.set(key, rest);
    return first;
  };
}

export type ReceiptSeverity = "ok" | "warn" | "down";

/** Identity on the wire wins over a bypass, a bypass over the plain case. */
export function receiptSeverity(receipt: PrivacyReceipt): ReceiptSeverity {
  if ((receipt.identityValuesOnWire ?? 0) > 0) return "down";
  const bypassed =
    (receipt.bypassedTools ?? []).length > 0 || receipt.unprotected === true;
  if (bypassed || receipt.nameDetector === "failed") return "warn";
  return "ok";
}

/** Each line states only what this receipt shows happened. */
export function receiptExplainerKeys(receipt: PrivacyReceipt): string[] {
  const bypassed =
    (receipt.bypassedTools ?? []).length > 0 || receipt.unprotected === true;
  const interned = receipt.datasetsInterned > 0;
  const prompt = (receipt.maskedPromptSpans ?? []).length > 0;
  const context = (receipt.maskedContextSpans ?? []).length > 0;
  const keys: string[] = [];
  if ((receipt.identityValuesOnWire ?? 0) > 0) keys.push("breach");
  if (interned) keys.push(bypassed ? "mixed" : "boundary");
  if (bypassed) keys.push("bypassed");
  if (prompt) keys.push("prompt_masked");
  if (context) keys.push("context_masked");
  if (receipt.nameDetector === "failed") keys.push("name_detector_failed");
  else if (receipt.nameDetector === "unconfigured" && (prompt || context)) {
    keys.push("name_detector_off");
  }
  if ((receipt.structuredPayloads ?? []).length > 0) keys.push("structured");
  if ((receipt.verifierEgress?.requests ?? 0) > 0) keys.push("fact_check");
  if ((receipt.toolErrors ?? []).length > 0) keys.push("tool_errors");
  return keys;
}

/** `3 (2 × person, 1 × email)`. Span types are an open set. */
export function formatMaskedSpans(spans: readonly PromptMaskedSpanInfo[]) {
  const byType = new Map<string, number>();
  for (const span of spans) {
    byType.set(span.type, (byType.get(span.type) ?? 0) + 1);
  }
  const parts = [...byType].map(([type, count]) => `${count} × ${type}`);
  return `${spans.length} (${parts.join(", ")})`;
}

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
}
