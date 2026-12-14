import {
  canAcknowledge,
  isReleaseBlocked,
  type ScanVerdictValue,
  type StepItem,
} from "@/components/ui";
import { toVerdict } from "@/features/skills/verdict";
import {
  DEPRECATED_MCP_TRANSPORTS,
  type McpDiscoveredTool,
  type McpGrantMatrixRow,
  type McpServerNode,
  type PublicMcpKeyBinding,
} from "@/lib/core/agent-builder";
import { ApiError } from "@/lib/core/api";

import { isConfigErrorCode } from "./server-config-lib";

export type ToolState = {
  verdict: ScanVerdictValue;
  /** A receipt exists and still matches the tool's content. */
  acknowledged: boolean;
  stale: boolean;
  /** Fail-closed: the tool cannot be released as it stands. */
  blocked: boolean;
  /** Blocked, and a receipt would lift it. */
  needsAcknowledgement: boolean;
};

export function toolState(tool: McpDiscoveredTool): ToolState {
  const v = tool.verdict;
  const verdict = v?.notYetScanned ? "not_yet_scanned" : toVerdict(v?.severity);
  const stale = Boolean(v?.acknowledgementStale);
  const acknowledged = Boolean(v?.acknowledged) && !stale;
  const blocked = isReleaseBlocked(verdict, acknowledged);
  return {
    verdict,
    acknowledged,
    stale,
    blocked,
    needsAcknowledgement: blocked && canAcknowledge(verdict),
  };
}

const VERDICT_RANK: Record<ScanVerdictValue, number> = {
  no_signals: 0,
  flagged: 1,
  pending: 2,
  not_yet_scanned: 3,
  too_large_to_scan: 4,
  scan_failed: 5,
  high_risk: 6,
};

/** Worst tool first. A blocked tool outranks any tool with a receipt. */
export function worstTool(server: McpServerNode): ToolState {
  const none = toolState({ name: "" });
  return (
    server.discoveredTools
      .map(toolState)
      .reduce<ToolState | null>((worst, state) => {
        if (!worst) return state;
        if (state.blocked !== worst.blocked) {
          return state.blocked ? state : worst;
        }
        return VERDICT_RANK[state.verdict] > VERDICT_RANK[worst.verdict]
          ? state
          : worst;
      }, null) ?? none
  );
}

export function isDeprecatedTransport(server: McpServerNode): boolean {
  return (
    server.transportDeprecated ??
    DEPRECATED_MCP_TRANSPORTS.includes(server.transport)
  );
}

/** Links out of third-party metadata. Anything but http(s) is dropped. */
export function safeHttpUrl(
  url: string | null | undefined,
): string | undefined {
  if (!url) return undefined;
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:" ? url : undefined;
  } catch {
    return undefined;
  }
}

/** Comma or line separated, trimmed. The server refuses blank entries. */
export function parseToolList(raw: string): string[] {
  return raw
    .split(/[,\n]/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function errorBody(error: unknown): Record<string, unknown> {
  if (!(error instanceof ApiError)) return {};
  try {
    const body: unknown = JSON.parse(error.body);
    return typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** What a failed Discover asks of the administrator. */
export type DiscoverNotice =
  | { kind: "auth"; serverId: string; host: string }
  | { kind: "config"; serverId: string; missing: string[] }
  | { kind: "placeholder"; serverId: string; placeholders: string[] }
  /** Core #2532 — the source entry declares a variable the kernel refuses. */
  | { kind: "refused"; serverId: string; code: string; key: string };

export function discoverNotice(
  error: unknown,
  serverId: string,
): DiscoverNotice | null {
  if (!(error instanceof ApiError)) return null;
  const body = errorBody(error);
  if (error.status === 409 && error.code === "mcp_needs_auth") {
    const host = body["issuerHost"];
    return {
      kind: "auth",
      serverId,
      host: typeof host === "string" ? host : "",
    };
  }
  if (error.status === 422 && error.code === "mcp_config_required") {
    return { kind: "config", serverId, missing: stringList(body["missing"]) };
  }
  if (error.status === 422 && isConfigErrorCode(error.code)) {
    const key = body["key"];
    return {
      kind: "refused",
      serverId,
      code: error.code,
      key: typeof key === "string" ? key : "",
    };
  }
  if (error.status === 422 && error.code === "mcp_endpoint_placeholder") {
    return {
      kind: "placeholder",
      serverId,
      placeholders: stringList(body["placeholders"]),
    };
  }
  return null;
}

/** Add, discover, acknowledge, release: where this installation stands. */
/** Where one server stands on its way to being usable. */
export function flowSteps(
  server: McpServerNode,
  grants: readonly McpGrantMatrixRow[] | undefined,
  needsLogin: boolean,
  connected: boolean,
  labels: {
    add: string;
    connect: string;
    discover: string;
    acknowledge: string;
    release: string;
  },
): StepItem[] {
  const tools = server.discoveredTools;
  const steps = [
    { label: labels.add, done: true },
    ...(needsLogin ? [{ label: labels.connect, done: connected }] : []),
    { label: labels.discover, done: tools.length > 0 },
    {
      label: labels.acknowledge,
      done:
        tools.length > 0 &&
        !tools.some((tool) => toolState(tool).needsAcknowledgement),
    },
    {
      label: labels.release,
      done: grants?.some((row) => row.serverId === server.id) ?? false,
    },
  ];
  const current = steps.findIndex((step) => !step.done);
  return steps.map(({ label, done }, index) => {
    if (done) return { label, state: "done" };
    return { label, state: index === current ? "current" : "pending" };
  });
}

/**
 * #1949: a key has one binding, so saving for a key that already has one is a
 * 409 `binding_exists` that carries what is stored. `null` for any other
 * error, or when the body names no binding.
 */
export function existingBinding(error: unknown): PublicMcpKeyBinding | null {
  if (
    !(error instanceof ApiError) ||
    error.status !== 409 ||
    error.code !== "binding_exists"
  ) {
    return null;
  }
  try {
    const body = JSON.parse(error.body) as { binding?: PublicMcpKeyBinding };
    return body.binding ?? null;
  } catch {
    return null;
  }
}

const DEAD_KEY_WARNINGS = new Set([
  "key_revoked",
  "key_expired",
  "key_id_unknown",
]);

/** MCP-35 — a binding whose key cannot authenticate is never shown "Active". */
export function bindingKeyInactive(binding: {
  warnings?: readonly { code: string }[];
}): boolean {
  return (binding.warnings ?? []).some((w) => DEAD_KEY_WARNINGS.has(w.code));
}
