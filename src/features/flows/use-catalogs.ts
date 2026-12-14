"use client";

import {
  type BlueprintBearer,
  isModeratorAgent,
  listAdminAgents,
} from "@/lib/core/agents";
import {
  getConductorActions,
  getConductorAgents,
  getConductorEventCatalog,
  getConductorGroups,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

export type Catalogs = {
  agents: { slug: string; name: string }[];
  actions: string[];
  /** MCP server id → human name, for `mcp:<server>:<tool>` actions. */
  serverNames: Record<string, string>;
  events: string[];
  groups: { key: string; label?: string; members?: string[] }[];
};

/**
 * The agents a workflow step may run. A moderator only moderates and runs
 * through its own engine; the kernel refuses it as a step
 * (`assertBlueprintAllows(agent, 'consultation')` in `realStepEffects.ts`),
 * although `/conductors/agents` lists it. Without the administrator list nothing is
 * filtered: the kernel's refusal still stands.
 */
export function stepAgents<T extends { slug: string }>(
  catalog: readonly T[],
  adminAgents: readonly (BlueprintBearer & { slug: string })[] | undefined,
): T[] {
  const moderators = new Set(
    (adminAgents ?? [])
      .filter((agent) => isModeratorAgent(agent))
      .map((agent) => agent.slug),
  );
  return catalog.filter((agent) => agent.slug && !moderators.has(agent.slug));
}

/**
 * Catalogs load one by one. A failed one only means free text there.
 * `reload` re-reads them: a group or agent made elsewhere on the page since
 * (the Groups tab) must show up in a dialog opened afterwards.
 */
export function useCatalogs(): Catalogs & { reload: () => void } {
  const agents = useResource(() => getConductorAgents(), []);
  const actions = useResource(() => getConductorActions(), []);
  const events = useResource(() => getConductorEventCatalog(), []);
  const groups = useResource(() => getConductorGroups(), []);
  const admin = useResource(() => listAdminAgents(), []);
  return {
    agents: stepAgents(agents.data?.agents ?? [], admin.data?.agents),
    actions: (actions.data?.actions ?? []).filter(Boolean),
    serverNames: actions.data?.serverNames ?? {},
    events: [
      ...new Set([
        ...(events.data?.events ?? []),
        ...(events.data?.endpointEvents ?? []),
      ]),
    ],
    groups: (groups.data?.groups ?? []).filter((group) => group.key),
    reload: () => {
      void agents.reload();
      void actions.reload();
      void events.reload();
      void groups.reload();
      void admin.reload();
    },
  };
}
