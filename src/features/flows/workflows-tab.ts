export type WorkflowsTab = "workflows" | "templates" | "groups" | "testbank";

/**
 * The tab `?tab=` opens: templates, or the groups (Conductor groups), where
 * the plugin page's access section links to (ADR 0424). Anything else opens
 * the workflows.
 */
export function workflowsTabOf(raw: string | null): WorkflowsTab {
  return raw === "templates" || raw === "groups" ? raw : "workflows";
}
