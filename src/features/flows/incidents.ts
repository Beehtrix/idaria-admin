/**
 * ADR 0419 — the open incident of a workflow: an unattended run (or a
 * scheduled start) failed and no clean run has happened since. A kernel
 * without incidents serves no `incident` field and no `/incidents` route;
 * both read as "no incident" here, never as an error on the page.
 */
import {
  ApiError,
  type ConductorWorkflow,
  listConductorWorkflows,
} from "@/lib/core/api";

import { conductorRequest as request } from "./api";

export const INCIDENT_CATEGORIES = [
  "auth",
  "unreachable",
  "refused",
  "service",
  "plugin",
  "timeout",
  "human",
  "workflow",
  "step_failed",
  "internal",
] as const;
export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];

export type WorkflowIncident = {
  id: string;
  workflowId: string;
  workflowSlug: string;
  workflowName: string;
  openedAt: string;
  lastFailedAt: string;
  failureCount: number;
  lastRunId: string | null;
  triggerKind: string;
  /** The step whose failure opened the incident; null for a failed start. */
  stepId: string | null;
  /** `mcp:<server>:<tool>` or a plugin action; null for other step kinds. */
  actionId: string | null;
  mcpServerId: string | null;
  error: {
    code: string | null;
    category: IncidentCategory;
    /** The kernel's own category when it is none of ours (shown, not hidden). */
    rawCategory: string | null;
    message: string | null;
  };
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
};

export type FlowWorkflow = ConductorWorkflow & {
  incident?: WorkflowIncident | null;
};

const BASE = "/v1/admin/conductors";

/** Narrows the kernel's incident; anything malformed counts as none. */
export function readIncident(value: unknown): WorkflowIncident | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Partial<WorkflowIncident>;
  if (typeof item.id !== "string" || typeof item.workflowSlug !== "string") {
    return null;
  }
  const error = (item.error ?? {}) as Partial<WorkflowIncident["error"]>;
  const known = INCIDENT_CATEGORIES.find((entry) => entry === error.category);
  const category = known ?? "internal";
  const rawCategory =
    !known && typeof error.category === "string" && error.category
      ? error.category
      : null;
  return {
    id: item.id,
    workflowId: item.workflowId ?? "",
    workflowSlug: item.workflowSlug,
    workflowName: item.workflowName ?? item.workflowSlug,
    openedAt: item.openedAt ?? "",
    lastFailedAt: item.lastFailedAt ?? item.openedAt ?? "",
    failureCount: typeof item.failureCount === "number" ? item.failureCount : 1,
    lastRunId: item.lastRunId ?? null,
    triggerKind: item.triggerKind ?? "",
    stepId: item.stepId ?? null,
    actionId: item.actionId ?? null,
    mcpServerId: item.mcpServerId ?? mcpServerOf(item.actionId ?? undefined),
    error: {
      code: error.code ?? null,
      category,
      rawCategory,
      message: error.message ?? null,
    },
    acknowledgedAt: item.acknowledgedAt ?? null,
    acknowledgedBy: item.acknowledgedBy ?? null,
  };
}

/** The workflow list with each row's incident, `null` where there is none. */
export async function listFlowWorkflows(): Promise<{
  workflows: FlowWorkflow[];
}> {
  return listConductorWorkflows().then(({ workflows }) => ({
    workflows: workflows.map((workflow) => ({
      ...workflow,
      incident: readIncident((workflow as FlowWorkflow).incident),
    })),
  }));
}

/** Open incidents for the navigation; a kernel without the route has none. */
export async function listOpenIncidents(): Promise<WorkflowIncident[]> {
  return request<{ incidents?: unknown[] }>(`${BASE}/incidents`, "GET")
    .then((result) =>
      (result.incidents ?? []).flatMap((entry) => {
        const incident = readIncident(entry);
        return incident ? [incident] : [];
      }),
    )
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.status === 404) return [];
      throw error;
    });
}

export async function acknowledgeIncident(
  slug: string,
): Promise<WorkflowIncident | null> {
  return request<{ incident?: unknown }>(
    `${BASE}/${encodeURIComponent(slug)}/incident/acknowledge`,
    "POST",
  ).then((result) => readIncident(result.incident));
}

/** `mcp:<server>:<tool>` → server id; other actions name no server. */
export function mcpServerOf(actionId: string | undefined): string | null {
  if (!actionId?.startsWith("mcp:")) return null;
  const rest = actionId.slice("mcp:".length);
  const separator = rest.indexOf(":");
  return separator > 0 ? rest.slice(0, separator) : null;
}
