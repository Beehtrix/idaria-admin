import type { AdminAgentDto } from "@/lib/core/agents";
import type { ConsultationGrantDto } from "@/lib/core/consultation";

import type { WorkforcePlan, WorkforceStep } from "./workforce-plan-api";
import { newAgentSlugs } from "./workforce-plan-logic";

/** How a plan touches an agent of the drawing. */
export type PlanDraftState = "new" | "changed";

/** Picture and role of a card, as the org chart reads them. */
export type OverlayIdentity = {
  avatarUrl: string | null;
  shortDescription: string | null;
  accentColor: string | null;
};

/** Every agent the plan creates or changes, by slug. */
export function planDrafts(
  plan: WorkforcePlan,
  steps: readonly WorkforceStep[],
): Map<string, PlanDraftState> {
  const fresh = newAgentSlugs(steps);
  const touched = new Set(steps.map((step) => step.agent));
  const state = (slug: string): PlanDraftState | null =>
    fresh.has(slug) ? "new" : touched.has(slug) ? "changed" : null;
  return new Map(
    plan.agents.flatMap((agent): [string, PlanDraftState][] => {
      const draft = state(agent.slug);
      return draft ? [[agent.slug, draft]] : [];
    }),
  );
}

type Team = { lead: string | null; members: string[] };

const teamOf = (agent: AdminAgentDto): Team => {
  const team = (agent as { team?: Partial<Team> }).team;
  return {
    lead: typeof team?.lead === "string" ? team.lead : null,
    members: Array.isArray(team?.members) ? team.members : [],
  };
};

/**
 * The agents of the instance as they would be after the plan: the agents it
 * creates are added (available to nobody, with the planned grants), and every
 * agent carries the plan's teams. The org chart draws this list, so a plan is
 * previewed in the same tree as the workforce.
 */
export function overlayAgents(
  agents: readonly AdminAgentDto[],
  plan: WorkforcePlan,
  drafts: ReadonlyMap<string, PlanDraftState>,
): AdminAgentDto[] {
  const created = plan.agents
    .filter((agent) => drafts.get(agent.slug) === "new")
    .map((agent): AdminAgentDto => ({
      id: `draft:${agent.slug}`,
      slug: agent.slug,
      name: agent.name,
      description: agent.role ?? null,
      privacy_profile: "default",
      status: "enabled",
      created_at: "",
      updated_at: "",
      active: false,
      memory_scope: [],
      plugins: agent.capabilities.map((id) => ({
        id,
        config: {},
        enabled: true,
      })),
      bindings: [],
      availability: {
        everyone: agent.available_to_everyone,
        channels: null,
        principals: [],
      },
      ...(agent.area !== undefined ? { area: agent.area } : {}),
    }));
  const leadOf = new Map(
    plan.teams.flatMap((team) =>
      team.members.map((member) => [member, team.lead] as const),
    ),
  );
  const membersOf = new Map(
    plan.teams.map((team) => [team.lead, team.members] as const),
  );
  return [...agents, ...created].map((agent) => {
    const team = teamOf(agent);
    const planned = plan.agents.find((entry) => entry.slug === agent.slug);
    const held = new Set(agent.plugins.map((plugin) => plugin.id));
    return {
      ...agent,
      plugins: [
        ...agent.plugins,
        ...(planned?.capabilities ?? [])
          .filter((id) => !held.has(id))
          .map((id) => ({ id, config: {}, enabled: true })),
      ],
      team: {
        lead: leadOf.get(agent.slug) ?? team.lead,
        members: [
          ...new Set([...team.members, ...(membersOf.get(agent.slug) ?? [])]),
        ],
      },
    };
  });
}

/**
 * Role and picture of the plan's agents. A new agent has no picture: its
 * card shows the initials until the administrator uploads one on the agent's page.
 */
export function overlayIdentities<T extends OverlayIdentity>(
  identities: ReadonlyMap<string, T>,
  plan: WorkforcePlan,
): Map<string, T | OverlayIdentity> {
  const next = new Map<string, T | OverlayIdentity>(identities);
  for (const agent of plan.agents) {
    const stored = identities.get(agent.slug);
    next.set(agent.slug, {
      ...(stored ?? { avatarUrl: null, accentColor: null }),
      shortDescription: agent.role ?? stored?.shortDescription ?? null,
    });
  }
  return next;
}

/** The consultation lines after the plan: the granted ones and the planned. */
export function overlayConsultations(
  grants: readonly ConsultationGrantDto[],
  plan: WorkforcePlan,
): ConsultationGrantDto[] {
  const granted = new Set(grants.map((grant) => `${grant.from}\n${grant.to}`));
  return [
    ...grants,
    ...plan.consultations
      .filter((pair) => !granted.has(`${pair.from}\n${pair.to}`))
      .map((pair): ConsultationGrantDto => ({
        from: pair.from,
        to: pair.to,
        channelScope: null,
        allowedCapabilities: [],
        memoryAccess: "none",
        disclosure: { default: pair.disclosure },
        maxCallsPerTurn: 0,
        maxCallsPerDay: 0,
        createdBy: "",
        createdAt: "",
        updatedBy: null,
        updatedAt: "",
      })),
  ];
}

/**
 * How a plan's agent stands, in the panel as in the org chart: `new` is
 * created, `changed` exists and a step writes to it, `proposal` exists and
 * nothing is written to it yet (its changes wait to be confirmed).
 */
export type PlanAgentStanding = PlanDraftState | "proposal";

export function planAgentStanding(
  drafts: ReadonlyMap<string, PlanDraftState> | null | undefined,
  slug: string,
): PlanAgentStanding {
  return drafts?.get(slug) ?? "proposal";
}
