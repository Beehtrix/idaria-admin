import {
  type AdminAgentDto,
  blueprintOfAgent,
  MODERATOR_BLUEPRINT,
  STANDARD_BLUEPRINT,
} from "@/lib/core/agents";
import type { AdminBlueprintDto } from "@/lib/core/blueprints";

export type BlueprintSection = {
  id: string;
  /** The registered descriptor; absent = no installed plugin delivers it. */
  blueprint: AdminBlueprintDto | undefined;
  agents: AdminAgentDto[];
};

/**
 * #2088: one section per blueprint other than `standard`, for every
 * blueprint the instance registers and every blueprint an existing agent
 * still has (its plugin may be gone, the agents are not). The moderator
 * comes first. `blueprints === null` = the middleware does not report them:
 * the moderator section is shown anyway, as before the endpoint.
 */
export function blueprintSections(
  agents: readonly AdminAgentDto[],
  blueprints: readonly AdminBlueprintDto[] | null,
): BlueprintSection[] {
  const registered = new Map(
    (blueprints ?? []).map((entry) => [entry.id, entry]),
  );
  const ids = new Set<string>(
    blueprints
      ? blueprints.filter((entry) => !entry.built_in).map((entry) => entry.id)
      : [MODERATOR_BLUEPRINT],
  );
  for (const agent of agents) {
    const id = blueprintOfAgent(agent);
    if (id !== STANDARD_BLUEPRINT) ids.add(id);
  }
  ids.delete(STANDARD_BLUEPRINT);
  return [...ids]
    .sort(
      (a, b) =>
        Number(b === MODERATOR_BLUEPRINT) - Number(a === MODERATOR_BLUEPRINT) ||
        a.localeCompare(b),
    )
    .map((id) => ({
      id,
      blueprint: registered.get(id),
      agents: agents.filter((agent) => blueprintOfAgent(agent) === id),
    }));
}

/** The agents the agent table shows: standard agents only. */
export function standardAgents(
  agents: readonly AdminAgentDto[],
): AdminAgentDto[] {
  return agents.filter(
    (agent) => blueprintOfAgent(agent) === STANDARD_BLUEPRINT,
  );
}
