import {
  type AgentAvailability,
  NEW_AGENT_AVAILABILITY,
} from "@/lib/core/agent-availability";

import type {
  WorkforceCapability,
  WorkforceIssue,
  WorkforcePlan,
  WorkforcePlanAgent,
  WorkforceStep,
} from "./workforce-plan-api";

export type StepState = "pending" | "running" | "done" | "failed" | "skipped";

export type StepRun = {
  step: WorkforceStep;
  state: StepState;
  /** The route's message for a failed step. */
  error?: string;
};

/** Every step as it stands before a run: what cannot run here is skipped. */
export function initialRuns(steps: readonly WorkforceStep[]): StepRun[] {
  return steps.map((step) => ({
    step,
    state: step.request ? "pending" : "skipped",
  }));
}

export function withRunState(
  runs: readonly StepRun[],
  id: string,
  state: StepState,
  error?: string,
): StepRun[] {
  return runs.map((run) =>
    run.step.id === id
      ? { step: run.step, state, ...(error !== undefined ? { error } : {}) }
      : run,
  );
}

export type RunCounts = { done: number; failed: number; skipped: number };

export function countRuns(runs: readonly StepRun[]): RunCounts {
  const count = (state: StepState) =>
    runs.filter((run) => run.state === state).length;
  return {
    done: count("done"),
    failed: count("failed"),
    // What did not run after a failure counts as skipped too.
    skipped: count("skipped") + count("pending"),
  };
}

export const hasBlockingIssue = (issues: readonly WorkforceIssue[]): boolean =>
  issues.some((issue) => issue.severity === "error");

/** The steps that create an agent tell which entries of the plan are new. */
export function newAgentSlugs(steps: readonly WorkforceStep[]): Set<string> {
  return new Set(
    steps
      .filter((step) => step.kind === "agent.create")
      .map((step) => step.agent),
  );
}

export function updateAgent(
  plan: WorkforcePlan,
  slug: string,
  change: Partial<WorkforcePlanAgent>,
): WorkforcePlan {
  return {
    ...plan,
    agents: plan.agents.map((agent) =>
      agent.slug === slug ? { ...agent, ...change } : agent,
    ),
  };
}

export function withoutCapability(
  plan: WorkforcePlan,
  slug: string,
  capability: string,
): WorkforcePlan {
  const agent = plan.agents.find((entry) => entry.slug === slug);
  if (!agent) return plan;
  return updateAgent(plan, slug, {
    capabilities: agent.capabilities.filter((id) => id !== capability),
  });
}

/**
 * Take an agent out of the plan. Relations that named it go with it when the
 * agent was new: they would point at nothing. An existing agent stays a valid
 * end of a relation.
 */
export function withoutAgent(
  plan: WorkforcePlan,
  slug: string,
  isNew: boolean,
): WorkforcePlan {
  const agents = plan.agents.filter((agent) => agent.slug !== slug);
  if (!isNew) return { ...plan, agents };
  return {
    ...plan,
    agents,
    teams: plan.teams
      .filter((team) => team.lead !== slug)
      .map((team) => ({
        ...team,
        members: team.members.filter((member) => member !== slug),
      }))
      .filter((team) => team.members.length > 0),
    consultations: plan.consultations.filter(
      (pair) => pair.from !== slug && pair.to !== slug,
    ),
    open_points: plan.open_points.filter((point) => point.agent !== slug),
  };
}

export function withDisclosure(
  plan: WorkforcePlan,
  from: string,
  to: string,
  disclosure: WorkforcePlan["consultations"][number]["disclosure"],
): WorkforcePlan {
  return {
    ...plan,
    consultations: plan.consultations.map((pair) =>
      pair.from === from && pair.to === to ? { ...pair, disclosure } : pair,
    ),
  };
}

export function withoutConsultation(
  plan: WorkforcePlan,
  from: string,
  to: string,
): WorkforcePlan {
  return {
    ...plan,
    consultations: plan.consultations.filter(
      (pair) => !(pair.from === from && pair.to === to),
    ),
  };
}

/** The personality axes an agent sets, strongest deviation from neutral first. */
export function personalityAxes(
  agent: WorkforcePlanAgent,
): { axis: string; value: number }[] {
  return Object.entries(agent.personality?.axes ?? {})
    .map(([axis, value]) => ({ axis, value }))
    .sort((a, b) => Math.abs(b.value - 50) - Math.abs(a.value - 50));
}

export type PlanSystem = {
  capability: WorkforceCapability;
  /** Slugs of the plan's agents that name the system. */
  agents: string[];
  /**
   * Names of the plan's systems that work through this one. Set for a
   * package no agent of the plan holds itself: it only has to be connected.
   */
  requiredBy?: string[];
};

/**
 * The connected systems a plan names, with the agents that get them, and
 * behind them the packages those systems work through that are not ready
 * yet. Kernel capabilities are part of the instance and need no connection.
 */
export function planSystems(
  plan: WorkforcePlan,
  capabilities: readonly WorkforceCapability[],
): PlanSystem[] {
  const named = capabilities
    .filter((capability) => capability.kind !== "kernel")
    .map((capability) => ({
      capability,
      agents: plan.agents
        .filter((agent) => agent.capabilities.includes(capability.id))
        .map((agent) => agent.slug),
    }))
    .filter((system) => system.agents.length > 0);
  const namedIds = new Set(named.map((system) => system.capability.id));
  const parents = new Map<string, PlanSystem>();
  for (const system of named) {
    for (const parent of system.capability.requires ?? []) {
      if (namedIds.has(parent.id)) continue;
      const known = parents.get(parent.id);
      parents.set(parent.id, {
        capability: known?.capability ?? {
          id: parent.id,
          name: parent.name,
          kind: "integration",
          writes: false,
          unavailable: false,
          state: parent.state,
        },
        agents: [],
        requiredBy: [...(known?.requiredBy ?? []), system.capability.name],
      });
    }
  }
  return [...named, ...parents.values()];
}

/**
 * Confirm or withdraw one proposed change to an existing agent. What is
 * confirmed is the proposal's token: the field and a digest of the value the
 * admin saw, so another value for the same field is not confirmed by it.
 * A kernel that sends no token is confirmed by the field name.
 */
export function withConfirmedChange(
  plan: WorkforcePlan,
  slug: string,
  proposal: { field: string; token?: string },
  confirmed: boolean,
): WorkforcePlan {
  const agent = plan.agents.find((entry) => entry.slug === slug);
  if (!agent) return plan;
  // One confirmation per field: an older token of the same field goes.
  const others = (agent.confirmed_changes ?? []).filter(
    (entry) =>
      entry !== proposal.field && !entry.startsWith(`${proposal.field}#`),
  );
  return updateAgent(plan, slug, {
    confirmed_changes: confirmed
      ? [...others, proposal.token ?? proposal.field]
      : others,
  });
}

/** An identity value as a line of text: personality sliders as "axis value" pairs. */
export function proposalText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const personality = value as {
      axes?: Record<string, number>;
      custom_notes?: string;
    };
    const axes = Object.entries(personality.axes ?? {})
      .map(([axis, level]) => `${axis} ${String(level)}`)
      .join(", ");
    return [axes, personality.custom_notes ?? ""].filter(Boolean).join(" · ");
  }
  return JSON.stringify(value);
}

/**
 * Who may use a team's lead once the plan is applied: what the instance
 * stores for it, with the plan's own "available to everyone" over it. A lead
 * the plan creates starts with nobody. `null`: the instance does not report
 * the availability of an agent it has.
 */
export function plannedLeadAvailability(
  plan: WorkforcePlan,
  lead: string,
  stored: AgentAvailability | null | undefined,
): AgentAvailability | null {
  const planned = plan.agents.find((agent) => agent.slug === lead);
  const base = stored === undefined ? NEW_AGENT_AVAILABILITY : stored;
  if (planned?.available_to_everyone) {
    return { ...(base ?? NEW_AGENT_AVAILABILITY), everyone: true };
  }
  return base;
}

/**
 * The members of the plan's teams that have more than one lead once the plan
 * is applied: the leads the instance already stores for them and the plan's.
 * Such a member is reached over each of its leads.
 */
export function membersWithSeveralLeads(
  plan: WorkforcePlan,
  stored: readonly { lead: string; member: string }[],
): { member: string; leads: string[] }[] {
  const planned = plan.teams.flatMap((team) =>
    team.members.map((member) => ({ lead: team.lead, member })),
  );
  const members = [...new Set(planned.map((pair) => pair.member))];
  return members
    .map((member) => ({
      member,
      leads: [
        ...new Set(
          [...stored, ...planned]
            .filter((pair) => pair.member === member)
            .map((pair) => pair.lead),
        ),
      ],
    }))
    .filter((entry) => entry.leads.length > 1);
}
