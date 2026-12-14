import type { MemoryPromoteSourceAxis } from "@/lib/core/api";
import { ApiError, type MemoryContextAxis } from "@/lib/core/api";

/**
 * Path algebra of the context memory. Layout:
 *   /memories/contexts/<slug>/<axis>/<ctxKey>/…
 * The administrator endpoint can only read below `/memories/contexts`.
 */

export const CONTEXTS_ROOT = "/memories/contexts";
const PRIVATE_MEMORY_ROOT = "/memories/private";

export const CONTEXT_AXES: readonly MemoryContextAxis[] = [
  "team",
  "channel",
  "user",
  "members",
];

export type ContextRef = {
  agentSlug: string;
  axis: MemoryContextAxis;
  ctxKey: string;
};

export type ContextLocation = ContextRef & { relPath: string };

export type PromoteSource = ContextLocation & {
  axis: MemoryPromoteSourceAxis;
};

function segments(path: string): string[] {
  return path.split("/").filter((segment) => segment.length > 0);
}

export function isPromotableAxis(
  axis: MemoryContextAxis,
): axis is MemoryPromoteSourceAxis {
  return axis !== "members";
}

export function agentTierRoot(agentSlug: string): string {
  return `${PRIVATE_MEMORY_ROOT}/${agentSlug}`;
}

export function axisRoot(agentSlug: string, axis: MemoryContextAxis): string {
  return `${CONTEXTS_ROOT}/${agentSlug}/${axis}`;
}

export function tierRoot(ref: ContextRef): string {
  return `${axisRoot(ref.agentSlug, ref.axis)}/${ref.ctxKey}`;
}

export function parseContextPath(path: string): ContextLocation | null {
  const parts = segments(path);
  const root = segments(CONTEXTS_ROOT);
  if (parts.length < root.length + 3) return null;
  if (root.some((expected, index) => parts[index] !== expected)) return null;
  const agentSlug = parts[root.length];
  const axis = parts[root.length + 1] as MemoryContextAxis;
  const ctxKey = parts[root.length + 2];
  if (!agentSlug || !ctxKey || !CONTEXT_AXES.includes(axis)) return null;
  return {
    agentSlug,
    axis,
    ctxKey,
    relPath: parts.slice(root.length + 3).join("/"),
  };
}

/** Segment-wise on purpose: `/memories/contextsX` is not inside. */
export function isInsideContexts(path: string): boolean {
  const parts = segments(path);
  const root = segments(CONTEXTS_ROOT);
  return (
    parts.length >= root.length &&
    root.every((expected, index) => parts[index] === expected)
  );
}

export function crumbsOf(path: string): { path: string; label: string }[] {
  const crumbs: { path: string; label: string }[] = [];
  let current = "";
  for (const segment of segments(path)) {
    current += `/${segment}`;
    if (isInsideContexts(current)) {
      crumbs.push({ path: current, label: segment });
    }
  }
  return crumbs;
}

export function parentOf(path: string): string | null {
  if (path === CONTEXTS_ROOT) return null;
  const parent = path.slice(0, path.lastIndexOf("/"));
  return isInsideContexts(parent) ? parent : CONTEXTS_ROOT;
}

export function basename(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isRouterNotFound(body: string): boolean {
  try {
    return (JSON.parse(body) as { error?: unknown }).error === "not_found";
  } catch {
    return false;
  }
}

/**
 * A mounted router always answers for the contexts root, so a 404 there, or
 * one that is not the router's own JSON, means the endpoint is not reachable.
 * It says nothing about the store.
 */
export function endpointMissing(error: unknown, path: string): boolean {
  if (!(error instanceof ApiError) || error.status !== 404) return false;
  return path === CONTEXTS_ROOT || !isRouterNotFound(error.body);
}

export function pathGone(error: unknown, path: string): boolean {
  return (
    error instanceof ApiError &&
    error.status === 404 &&
    !endpointMissing(error, path)
  );
}
