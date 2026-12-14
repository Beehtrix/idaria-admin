import {
  adminMemoryContextsFileUrl,
  adminMemoryContextsListUrl,
  ApiError,
  type ExcerptMergeDetailDto,
  getExcerptMergeDetail,
  listExcerptMergeCandidates,
  type MemorableKnowledgeNode,
  type MemoryListResponse,
  type PalaiaExcerptNode,
  type UpdateExcerptRequest,
  type UpdateMemoryRequest,
} from "@/lib/core/api";

import type {
  GraphNode,
  GraphStats,
  IssueOverlay,
  MemoryView,
  PlanOverlay,
  RunTraceView,
  SessionSummary,
  SessionView,
  TopicOverlay,
} from "./graph/graph-types";

/**
 * Feature-local additions to `src/lib/core/api.ts`. Unlike `getJson` this never
 * bounces to /login: these screens must tell an expired session apart from a
 * missing service, and they render that state themselves.
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/bot-api${path}`, {
    ...init,
    headers: { accept: "application/json", ...(init?.headers ?? {}) },
    credentials: "include",
    cache: "no-store",
  });
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `${init?.method ?? "GET"} ${path} failed: ${res.status}`,
      text,
    );
  }
  return (text.length > 0 ? JSON.parse(text) : undefined) as T;
}

function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// Curated memories. The core helpers throw plain `Error`s; these keep the
// `ApiError` so the screens can react to status and code.

export function patchMemory(
  id: string,
  patch: UpdateMemoryRequest,
): Promise<MemorableKnowledgeNode> {
  return send("PATCH", `/v1/memory/${encodeURIComponent(id)}`, patch);
}

export function removeMemory(id: string, reason?: string): Promise<void> {
  return send(
    "DELETE",
    `/v1/memory/${encodeURIComponent(id)}`,
    reason ? { reason } : {},
  );
}

export function patchMemoryExcerpt(
  id: string,
  position: number,
  patch: UpdateExcerptRequest,
): Promise<PalaiaExcerptNode> {
  return send(
    "PATCH",
    `/v1/memory/${encodeURIComponent(id)}/excerpts/${String(position)}`,
    patch,
  );
}

export function addMemoryOwner(
  id: string,
  idariaUserId: string,
  reason?: string,
): Promise<{ owners: string[] }> {
  return send("POST", `/v1/memory/${encodeURIComponent(id)}/owners`, {
    idariaUserId,
    ...(reason ? { reason } : {}),
  });
}

export function removeMemoryOwner(
  id: string,
  userId: string,
  reason?: string,
): Promise<{ owners: string[] }> {
  return send(
    "DELETE",
    `/v1/memory/${encodeURIComponent(id)}/owners/${encodeURIComponent(userId)}`,
    reason ? { reason } : {},
  );
}

// Excerpt duplicates. `GET /v1/admin/duplicates/excerpts` is shadowed by
// `GET /:id` in the middleware and answers `duplicates.not_found`. The marker
// ids are still reachable through the dev graph, so the list falls back to
// them; without dev endpoints the screen reports the list as unavailable.

export type ExcerptListStatus = "open" | "resolved" | "dismissed";

async function listExcerptsViaGraph(
  status: ExcerptListStatus | undefined,
): Promise<ExcerptMergeDetailDto[]> {
  const overlay = await getGraphIssues();
  const nodes = overlay.excerptMergeCandidates.filter(
    (node) => status === undefined || node.props["status"] === status,
  );
  const details = await Promise.all(
    nodes.map((node) => getExcerptMergeDetail(node.id).catch(() => null)),
  );
  return details.filter(
    (detail): detail is ExcerptMergeDetailDto => detail !== null,
  );
}

export async function listExcerptDuplicates(
  status: ExcerptListStatus | undefined,
  limit: number,
): Promise<ExcerptMergeDetailDto[]> {
  return listExcerptMergeCandidates({ status, limit })
    .then((res) => res.items)
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) {
        return listExcerptsViaGraph(status);
      }
      throw error;
    });
}

// Graph lifecycle

export type LifecycleStats = {
  totalTurns: number;
  byTier: { HOT: number; WARM: number; COLD: number };
  byEntryType: { memory: number; process: number; task: number };
  decayDistribution: {
    high: number;
    upperMid: number;
    lowerMid: number;
    cold: number;
  };
  topScopesByCount: { scope: string; count: number; chars: number }[];
  quotas?: { hotMaxEntries: number; maxTotalChars: number };
};

export type DecaySweepStats = {
  decayUpdated: number;
  hotToWarm: number;
  warmToCold: number;
  doneTasksDeleted: number;
  durationMs: number;
};

export type GcSweepStats = {
  scopesAffected: number;
  evictedByCount: number;
  evictedByChars: number;
  durationMs: number;
};

export type AccessFlushStats = {
  flushed: number;
  promotedColdToWarm: number;
  durationMs: number;
};

export type LifecycleLastRuns = {
  decay: { at: string; stats: DecaySweepStats } | null;
  gc: { at: string; stats: GcSweepStats } | null;
  accessFlush: { at: string; stats: AccessFlushStats } | null;
};

export type LifecycleRun = "run-decay" | "run-gc" | "run-access-flush";

const LIFECYCLE = "/v1/admin/kg-lifecycle";

export function getLifecycleStats(): Promise<LifecycleStats> {
  return request(`${LIFECYCLE}/stats`);
}

export function getLifecycleLastRuns(): Promise<LifecycleLastRuns> {
  return request(`${LIFECYCLE}/last-runs`);
}

export function runLifecycle(run: LifecycleRun): Promise<{ ok: boolean }> {
  return send("POST", `${LIFECYCLE}/${run}`);
}

// Graph priorities

export type PriorityAction = "block" | "boost";

export type PriorityRecord = {
  agentId: string;
  entryExternalId: string;
  action: PriorityAction;
  weight: number;
  reason: string | null;
  updatedAt: string;
};

function priorityPath(agentId: string, entryId?: string): string {
  const base = `/v1/admin/kg-priorities/${encodeURIComponent(agentId)}`;
  return entryId === undefined
    ? base
    : `${base}/${encodeURIComponent(entryId)}`;
}

export function listPriorities(
  agentId: string,
): Promise<{ records: PriorityRecord[] }> {
  return request(priorityPath(agentId));
}

export function upsertPriority(
  agentId: string,
  entryId: string,
  body: { action: PriorityAction; weight?: number; reason: string | null },
): Promise<{ ok: boolean }> {
  return send("POST", priorityPath(agentId, entryId), body);
}

export function removePriority(
  agentId: string,
  entryId: string,
): Promise<unknown> {
  return send("DELETE", priorityPath(agentId, entryId));
}

// Context memory. Deliberately not `getJson`: a 401 is rendered in place.

export async function listContextDirectory(
  path: string,
): Promise<MemoryListResponse> {
  const url = adminMemoryContextsListUrl(path);
  const res = await fetch(url, { credentials: "include", cache: "no-store" });
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new ApiError(res.status, `GET ${url} failed`, text);
  return JSON.parse(text) as MemoryListResponse;
}

export async function readContextFile(path: string): Promise<string> {
  const url = adminMemoryContextsFileUrl(path);
  const res = await fetch(url, { credentials: "include", cache: "no-store" });
  const text = await res.text().catch(() => "");
  if (!res.ok) throw new ApiError(res.status, `GET ${url} failed`, text);
  return text;
}

// Dev graph explorer

const GRAPH = "/dev/graph";

export function getGraphStats(): Promise<GraphStats> {
  return request(`${GRAPH}/stats`);
}

export function getGraphSessions(): Promise<{ sessions: SessionSummary[] }> {
  return request(`${GRAPH}/sessions`);
}

export function getGraphSession(scope: string): Promise<SessionView> {
  return request(`${GRAPH}/session/${encodeURIComponent(scope)}`);
}

export function getGraphRun(turnId: string): Promise<RunTraceView> {
  return request(`${GRAPH}/run?turnId=${encodeURIComponent(turnId)}`);
}

export function getGraphNeighbors(
  nodeId: string,
): Promise<{ nodeId: string; neighbors: GraphNode[] }> {
  return request(`${GRAPH}/neighbors?nodeId=${encodeURIComponent(nodeId)}`);
}

export function getGraphMemories(scope: string): Promise<MemoryView> {
  return request(`${GRAPH}/memories?scope=${encodeURIComponent(scope)}`);
}

export function getGraphTopics(): Promise<TopicOverlay> {
  return request(`${GRAPH}/topics`);
}

export function getGraphIssues(): Promise<IssueOverlay> {
  return request(`${GRAPH}/issues`);
}

export function getGraphPlans(scope: string): Promise<PlanOverlay> {
  return request(`${GRAPH}/plans?scope=${encodeURIComponent(scope)}`);
}
