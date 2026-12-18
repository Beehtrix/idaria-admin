import { type AdminAgentDto, isModeratorAgent } from "@/lib/core/agents";
import type {
  ConsultationGrantDto,
  DisclosureLevel,
} from "@/lib/core/consultation";

import {
  type AgentTeamDto,
  supportsTeams,
  type TeamAsking,
  teamAsking,
} from "../canvas/canvas-team-api";

export const MAX_CALLS_PER_TURN = 10;
export const MAX_CALLS_PER_DAY = 10_000;
export const DEFAULT_CALLS_PER_TURN = 2;
export const DEFAULT_CALLS_PER_DAY = 50;

/** Disclosure keys the form edits; other keys of a stored grant are kept. */
export const FORM_DISCLOSURE_KEYS = ["context", "default"] as const;

/** The level the runtime applies: the key, else `default`, else `none`. */
export function effectiveLevel(
  disclosure: Readonly<Record<string, DisclosureLevel>>,
  key: string,
): DisclosureLevel {
  return disclosure[key] ?? disclosure["default"] ?? "none";
}

/** A whole number within 1…max; anything unreadable is the fallback. */
export function clampCalls(raw: string, max: number, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, 1), max);
}

function enabledPlugins(agent: AdminAgentDto | undefined): Set<string> {
  return new Set(
    (agent?.plugins ?? []).filter((p) => p.enabled).map((p) => p.id),
  );
}

/**
 * Capabilities a grant may name: plugins both agents hold enabled (the
 * runtime envelope is grant ∩ A ∩ B), plus stored ones that are no longer
 * shared — kept on save, they come back with the plugin.
 */
export function offeredCapabilities(
  self: AdminAgentDto,
  target: AdminAgentDto | undefined,
  stored: readonly string[],
): { shared: string[]; stale: string[] } {
  const theirs = enabledPlugins(target);
  const shared = [...enabledPlugins(self)]
    .filter((id) => theirs.has(id))
    .sort();
  const stale = stored.filter((id) => !shared.includes(id)).sort();
  return { shared, stale };
}

/** Agents a new grant may name: enabled, not moderators, not A, not granted. */
export function grantTargets(
  agents: readonly AdminAgentDto[],
  selfSlug: string,
  consults: readonly ConsultationGrantDto[],
): AdminAgentDto[] {
  const granted = new Set(consults.map((grant) => grant.to));
  return agents.filter(
    (agent) =>
      agent.slug !== selfSlug &&
      agent.status === "enabled" &&
      !isModeratorAgent(agent) &&
      !granted.has(agent.slug),
  );
}

/** A colleague this agent asks, or is asked by, because of the team alone. */
export type TeamConsult = {
  slug: string;
  name: string;
  /** How the lead asks this member, as the kernel decides it. */
  asking: TeamAsking;
};

/**
 * The members this agent asks over its team. The assignment is the
 * permission there: no switch and no grant is needed. A member that also has
 * a grant row is left to that row, which sets its terms.
 */
export function teamConsults(
  team: AgentTeamDto | null | undefined,
  consults: readonly ConsultationGrantDto[],
  leadIsDefault: boolean,
): TeamConsult[] {
  const granted = new Set(consults.map((grant) => grant.to));
  return (team?.members ?? [])
    .filter((member) => !granted.has(member.slug))
    .map((member) => ({
      slug: member.slug,
      name: member.name,
      asking: teamAsking(team, member.slug, leadIsDefault),
    }));
}

/** The leads of an agent, the first one first; an older kernel names one. */
export function teamLeads(
  team: AgentTeamDto | null | undefined,
): Array<{ slug: string; name: string }> {
  if (!team) return [];
  if (Array.isArray(team.leads)) {
    return team.leads.map(({ slug, name }) => ({ slug, name }));
  }
  return team.lead ? [team.lead] : [];
}

/**
 * The leads that ask this agent over their team: each lead's own team says
 * how it asks this member. A lead that also holds a grant row is left to it.
 */
export function teamConsultedBy(
  self: string,
  leadTeams: readonly LeadTeam[],
  consultedBy: readonly ConsultationGrantDto[],
): TeamConsult[] {
  const granted = new Set(consultedBy.map((grant) => grant.from));
  return leadTeams
    .filter(({ lead }) => !granted.has(lead.slug))
    .map(({ lead, team }) => ({
      slug: lead.slug,
      name: lead.name,
      asking: teamAsking(team, self, lead.isDefault),
    }));
}

/** A lead of this agent with its own team; `null` where it could not be read. */
export type LeadTeam = {
  lead: { slug: string; name: string; isDefault: boolean };
  team: AgentTeamDto | null;
};

/**
 * Whether a team verdict lets this agent ask a member, or a lead ask it,
 * over the team. Grant rows count too: the assignment permits there as well.
 */
export function teamPermitsAny(
  self: string,
  own: AgentTeamDto | null | undefined,
  selfIsDefault: boolean,
  leadTeams: readonly LeadTeam[],
): boolean {
  return (
    (own?.members ?? []).some(
      (member) => teamAsking(own, member.slug, selfIsDefault) === "team",
    ) ||
    leadTeams.some(
      ({ lead, team }) => teamAsking(team, self, lead.isDefault) === "team",
    )
  );
}

/**
 * What the pane knows about teams. `unsupported` needs an agent list that
 * arrived and reports no team; a list that failed says nothing about the
 * kernel, so it is `unavailable` like a failed team read. A team read that
 * is under way is `loading` even with an earlier answer at hand: that answer
 * may be older than the grants shown next to it.
 */
export type TeamView = "loading" | "unavailable" | "unsupported" | "ready";

export function teamView(input: {
  agents: readonly AdminAgentDto[] | undefined;
  agentsFailed: boolean;
  teamsLoaded: boolean;
  teamsLoading: boolean;
  teamsFailed: boolean;
}): TeamView {
  if (input.agents === undefined) {
    return input.agentsFailed ? "unavailable" : "loading";
  }
  if (!supportsTeams(input.agents)) return "unsupported";
  if (input.teamsFailed) return "unavailable";
  return input.teamsLoaded && !input.teamsLoading ? "ready" : "loading";
}

/**
 * What the team says about a member that has a grant row: `null` for an
 * agent outside the team and where the kernel reported nothing.
 */
export function grantRowTeamAsking(
  team: AgentTeamDto | null | undefined,
  member: string,
  leadIsDefault: boolean,
): TeamAsking | null {
  if (!team?.members.some((entry) => entry.slug === member)) return null;
  const asking = teamAsking(team, member, leadIsDefault);
  return asking === "unknown" ? null : asking;
}
