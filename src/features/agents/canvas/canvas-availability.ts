import type { AgentAvailability } from "@/lib/core/agent-availability";

import { roomLabelIndex, type RoomLabelOf } from "../shared/room-access-lines";
import type { AgentAccess, CanvasGraph } from "./canvas-model";
import type { TeamAsking } from "./canvas-team-api";

/**
 * How people get to an agent, as the inspector words it. A team member that
 * nobody may use directly is not an alarm: whoever may use its lead reaches
 * it over the lead (ADR 0387).
 */
export type AvailabilityStanding =
  /** The middleware reports no availability. */
  | "unreported"
  /** People may use it themselves. */
  | "direct"
  /** Nobody may use it directly; its lead passes questions on. */
  | "via_lead"
  /** In a team, but nobody may use the lead either. */
  | "lead_unused"
  /** In a team, but the lead cannot ask it. */
  | "lead_cannot_ask"
  /** Nobody may use it and it is in no team. */
  | "nobody";

/** The lead of an agent, as far as reaching the agent over it goes. */
export type LeadReach = {
  access: AgentAccess;
  /** `null` while the kernel's answer is still loading. */
  asking: TeamAsking | null;
};

const ASKING_OPEN: readonly (TeamAsking | null)[] = [
  "team",
  "grant",
  // Not known is not a refusal: the team assignment is the permission.
  "unknown",
  null,
];

/** Whether the lead passes questions on to its member, and if not, why. */
export function leadReach(
  lead: LeadReach,
): "open" | "lead_unused" | "lead_cannot_ask" {
  if (lead.access.who === "nobody") return "lead_unused";
  return ASKING_OPEN.includes(lead.asking) ? "open" : "lead_cannot_ask";
}

/**
 * `leads`: every lead of the agent. One that passes questions on is enough
 * to reach it; without any, the reason of the first lead is named.
 */
export function availabilityStanding(
  access: AgentAccess,
  leads: readonly LeadReach[],
): AvailabilityStanding {
  if (access.who === null) return "unreported";
  if (access.who !== "nobody") return "direct";
  if (leads.length === 0) return "nobody";
  const reaches = leads.map(leadReach);
  if (reaches.includes("open")) return "via_lead";
  return reaches.every((reach) => reach === "lead_unused")
    ? "lead_unused"
    : "lead_cannot_ask";
}

/** An availability wide enough to be named before a team passes it on. */
export type BroadAvailability =
  "everyone_all_channels" | "everyone" | "all_channels";

/** `null`: named people in named channels, or nobody at all. */
export function broadAvailability(
  availability: AgentAvailability,
): BroadAvailability | null {
  const reachesNobody =
    (!availability.everyone && availability.principals.length === 0) ||
    availability.channels?.length === 0;
  if (reachesNobody) return null;
  const allChannels = availability.channels === null;
  if (availability.everyone) {
    return allChannels ? "everyone_all_channels" : "everyone";
  }
  return allChannels ? "all_channels" : null;
}

/** Everyone who reaches an agent, over all the ways there are to it. */
export type ReachTotal = {
  /** One way is open to everyone. */
  everyone: boolean;
  /** People and roles named on any way, each once, in the order met. */
  principals: string[];
};

/**
 * The sum over the ways to an agent: its own availability and that of every
 * lead that passes questions on. A way that reaches nobody adds nothing.
 * Channels are not summed: they hold per way, not per person.
 */
export function reachTotal(ways: readonly AgentAvailability[]): ReachTotal {
  const open = ways.filter(
    (way) =>
      (way.everyone || way.principals.length > 0) &&
      (way.channels === null || way.channels.length > 0),
  );
  return {
    everyone: open.some((way) => way.everyone),
    principals: [...new Set(open.flatMap((way) => way.principals))],
  };
}

/** The chat names the canvas knows, for the rooms of ADR 0389. */
export function roomLabelsOfGraph(graph: CanvasGraph): RoomLabelOf {
  return roomLabelIndex(
    graph.nodes.flatMap((node) =>
      node.type === "channel"
        ? node.data.chats.map((row) => ({
            channelType: node.data.channelType,
            key: row.key,
            label: row.label,
          }))
        : [],
    ),
  );
}
