import type { AgentAvailability } from "@/lib/core/agent-availability";
import {
  type AdminAgentDto,
  type BroadReachConfirmation,
  callJson,
  confirmationFields,
  isModeratorAgent,
  revisionField,
} from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

/**
 * Who leads whom: the team relation between agents (lead → member). A team
 * orders the workforce and takes its members along into a channel; it gives
 * no instructions and no data access (agents stay peers, ADRs 0012, 0013).
 */
export type TeamRelation = {
  /** Slug of the agent that leads the team. */
  lead: string;
  /** Slug of the agent that belongs to it. */
  member: string;
};

const isSlug = (value: unknown): value is string =>
  typeof value === "string" && value !== "";

type ReportedTeam = { lead?: unknown; leads?: unknown; members?: unknown };

const reportedTeam = (agent: AdminAgentDto): ReportedTeam | null => {
  const team = (agent as { team?: unknown }).team;
  return typeof team === "object" && team !== null ? team : null;
};

/**
 * Whether the kernel knows teams at all: it then reports `team` on every
 * agent of the list. An older one has no team routes, so the canvas offers
 * no team writes there.
 */
export function supportsTeams(agents: readonly AdminAgentDto[]): boolean {
  return agents.some((agent) => "team" in agent);
}

/**
 * Whether the kernel lets an agent have several leads: it then reports
 * `team.leads`. An older one knows `team.lead` only and refuses a second.
 */
export function supportsManyLeads(agents: readonly AdminAgentDto[]): boolean {
  return agents.some((agent) => Array.isArray(reportedTeam(agent)?.leads));
}

/** The leads an agent reports for itself, the first one first. */
function reportedLeads(team: ReportedTeam): string[] {
  if (Array.isArray(team.leads)) return team.leads.filter(isSlug);
  return isSlug(team.lead) ? [team.lead] : [];
}

/**
 * The team relations the agents list reports: every agent carries
 * `team: { lead, leads, members }` in slugs. Read defensively: a kernel that
 * predates teams sends no field and the canvas draws no team, one that
 * predates several leads sends `lead` only. A pair named from both ends
 * counts once. What an agent says about its own leads comes first, so its
 * first lead stays its first here: that is the one it stands under.
 */
export function teamsOfAgents(
  agents: readonly AdminAgentDto[],
): TeamRelation[] {
  const fromMembers = agents.flatMap((agent) => {
    const team = reportedTeam(agent);
    return team === null
      ? []
      : reportedLeads(team).map((lead) => ({ lead, member: agent.slug }));
  });
  const fromLeads = agents.flatMap((agent) => {
    const members = reportedTeam(agent)?.members;
    return (Array.isArray(members) ? members : [])
      .filter(isSlug)
      .map((member) => ({ lead: agent.slug, member }));
  });
  const seen = new Set<string>();
  return [...fromMembers, ...fromLeads].filter(({ lead, member }) => {
    const key = `${lead}\n${member}`;
    if (lead === member || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Why the assignment alone does not let a lead ask a member (ADR 0387). */
export const TEAM_CONSULTATION_REASONS = [
  "lead_is_default_agent",
  "lead_not_active",
  "member_not_active",
  "blueprint",
] as const;

export type TeamConsultationReason = (typeof TEAM_CONSULTATION_REASONS)[number];

/** Whether the lead can ask one member, as the kernel's broker decides it. */
export type TeamConsultationDto = {
  ready?: boolean;
  /** What makes it ready: the assignment, an own grant, or nothing. */
  by?: string | null;
  /** Absent on a kernel that predates the reason; `null` = nothing blocks. */
  reason?: string | null;
};

/** One agent's team as `GET /v1/admin/agents/:slug/team` reports it. */
export type AgentTeamDto = {
  slug: string;
  /** Revision of the lead's team (ADR 0277); a write carries it. */
  revision: number;
  lead: { slug: string; name: string } | null;
  /**
   * Every lead of the agent, the first one first, with whom each is
   * available to. Absent on a kernel with one lead per agent; without
   * `availability` where the kernel could not read it.
   */
  leads?: Array<{
    slug: string;
    name: string;
    availability?: AgentAvailability;
  }>;
  members: Array<{
    slug: string;
    name: string;
    consultation?: TeamConsultationDto;
  }>;
};

/**
 * How a lead asks one member: over the team, over an own grant, not at all
 * (with the kernel's reason), or not known yet. `default_lead`: the
 * instance's default agent holds base modules only (ADR 0366), so the team's
 * consultation does not apply to it (ADR 0387).
 */
export type TeamAsking =
  | "team"
  | "grant"
  | "default_lead"
  | "lead_not_active"
  | "member_not_active"
  | "blueprint"
  | "not_ready"
  | "unknown";

const ASKING_BY_REASON: Record<TeamConsultationReason, TeamAsking> = {
  lead_is_default_agent: "default_lead",
  lead_not_active: "lead_not_active",
  member_not_active: "member_not_active",
  blueprint: "blueprint",
};

const isReason = (value: unknown): value is TeamConsultationReason =>
  (TEAM_CONSULTATION_REASONS as readonly unknown[]).includes(value);

/**
 * Reads what the kernel reports for `member` in the lead's team. A kernel
 * that sends `reason` is followed as it is. One that predates it says ready
 * for every member, so there the default agent as lead is named from what
 * this client knows (`leadIsDefault`).
 */
export function teamAsking(
  team: AgentTeamDto | null | undefined,
  member: string,
  leadIsDefault: boolean,
): TeamAsking {
  const reported = team?.members.find(
    (entry) => entry.slug === member,
  )?.consultation;
  const reportsReason = reported !== undefined && "reason" in reported;
  if (!reportsReason && leadIsDefault) return "default_lead";
  if (typeof reported?.ready !== "boolean") return "unknown";
  if (reported.ready && reported.by === "team") return "team";
  if (!reportsReason) return "not_ready";
  if (reported.ready && reported.by === "grant") return "grant";
  return isReason(reported.reason)
    ? ASKING_BY_REASON[reported.reason]
    : "not_ready";
}

const teamPath = (lead: string, member?: string) =>
  `/v1/admin/agents/${encodeURIComponent(lead)}/team${
    member === undefined ? "" : `/members/${encodeURIComponent(member)}`
  }`;

export function getAgentTeam(slug: string): Promise<AgentTeamDto> {
  return callJson<AgentTeamDto>(teamPath(slug));
}

/**
 * Puts `member` into the team of `lead`. Idempotent; carries the revision the
 * lead's team was read at, a stale one answers 409.
 */
export async function addTeamMember(
  lead: string,
  member: string,
  expectedRevision: number | undefined,
  /** The administrator confirmed what the team opens to everyone. */
  confirmBroadReach: BroadReachConfirmation = false,
): Promise<void> {
  await callJson(teamPath(lead, member), {
    method: "PUT",
    body: JSON.stringify({
      ...revisionField(expectedRevision),
      ...confirmationFields(confirmBroadReach),
    }),
  });
}

/** Takes `member` out of the team of `lead`. */
export async function removeTeamMember(
  lead: string,
  member: string,
  expectedRevision: number | undefined,
): Promise<void> {
  await callJson(teamPath(lead, member), {
    method: "DELETE",
    body: JSON.stringify(revisionField(expectedRevision)),
  });
}

/** Refusals of the team routes this client can put into words. */
export const TEAM_ERROR_CODES = [
  "self_member",
  "not_found",
  "blueprint_omits",
  "team_member_has_lead",
  "team_cycle",
  "preview_draft_agent",
  "config_revision_conflict",
] as const;

export type TeamErrorCode = (typeof TEAM_ERROR_CODES)[number];

/** The kernel's refusal when it is one this client can name, else `null`. */
export function parseTeamErrorCode(err: unknown): TeamErrorCode | null {
  const code = err instanceof ApiError ? err.code : null;
  return code !== null && (TEAM_ERROR_CODES as readonly string[]).includes(code)
    ? (code as TeamErrorCode)
    : null;
}

/** Why two agents cannot be lead and member; `null` = they can. */
export type TeamRefusal = "self" | "moderator" | "cycle" | "same";

/** Every lead of `slug`, the one it stands under first. */
export function leadsOf(
  slug: string,
  teams: readonly TeamRelation[],
): string[] {
  return teams.filter((team) => team.member === slug).map((team) => team.lead);
}

/** The lead `slug` stands under in the chart, when it has one. */
export function leadOf(
  slug: string,
  teams: readonly TeamRelation[],
): string | null {
  return leadsOf(slug, teams)[0] ?? null;
}

/** The agents `slug` leads. */
export function membersOf(
  slug: string,
  teams: readonly TeamRelation[],
): string[] {
  return teams.filter((team) => team.lead === slug).map((team) => team.member);
}

/** Every agent above `slug`, over all of its leads. */
function leadsAbove(slug: string, teams: readonly TeamRelation[]): string[] {
  const above: string[] = [];
  const open = [...leadsOf(slug, teams)];
  while (open.length > 0) {
    const at = open.shift() as string;
    if (above.includes(at)) continue;
    above.push(at);
    open.push(...leadsOf(at, teams));
  }
  return above;
}

/**
 * What the kernel would refuse, known before asking: an agent in its own
 * team, a moderator on either end, a circle, or a pair that already is one.
 */
export function teamRefusal(
  lead: AdminAgentDto | undefined,
  member: AdminAgentDto | undefined,
  teams: readonly TeamRelation[],
): TeamRefusal | null {
  if (!lead || !member) return null;
  if (lead.slug === member.slug) return "self";
  if (isModeratorAgent(lead) || isModeratorAgent(member)) {
    return "moderator";
  }
  if (leadsOf(member.slug, teams).includes(lead.slug)) return "same";
  return leadsAbove(lead.slug, teams).includes(member.slug) ? "cycle" : null;
}
