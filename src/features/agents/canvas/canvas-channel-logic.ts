import type { AgentAvailability } from "@/lib/core/agent-availability";
import { type AdminAgentDto, isModeratorAgent } from "@/lib/core/agents";

/**
 * A line from a channel to an agent can mean three different things, and
 * the kernel keeps them apart (terminology: availability is not routing):
 *
 *  - `access`: the agent may answer in this channel (its availability);
 *  - `chat`: it answers in one chat (a binding);
 *  - `default`: it answers unaddressed messages in this channel.
 */
export type ChannelMeaning = "access" | "chat" | "default";

export type ChannelAccess =
  /** Availability names every channel: nothing to add. */
  | "all"
  /** The channel is in the list already. */
  | "listed"
  /** The list exists and lacks the channel. */
  | "missing"
  /** The middleware reports no availability. */
  | "unknown";

export function channelAccess(
  agent: AdminAgentDto,
  channelType: string,
): ChannelAccess {
  const availability = agent.availability;
  if (!availability) return "unknown";
  if (availability.channels === null) return "all";
  return availability.channels.includes(channelType) ? "listed" : "missing";
}

/** The availability with the channel added; `null` when nothing changes. */
export function withChannel(
  availability: AgentAvailability,
  channelType: string,
): AgentAvailability | null {
  if (
    availability.channels === null ||
    availability.channels.includes(channelType)
  ) {
    return null;
  }
  return {
    ...availability,
    channels: [...availability.channels, channelType],
  };
}

/** Nobody may use the agent: a channel alone changes nothing about that. */
export function reachesNobody(agent: AdminAgentDto): boolean {
  const availability = agent.availability;
  return (
    availability !== undefined &&
    !availability.everyone &&
    availability.principals.length === 0
  );
}

/** Which meanings the dialog offers, and why one is not offered. */
export function meaningsFor(
  agent: AdminAgentDto,
  channelType: string,
): Record<ChannelMeaning, { offered: boolean; reason: string | null }> {
  const moderator = isModeratorAgent(agent);
  const access = channelAccess(agent, channelType);
  return {
    access: {
      offered: access === "missing",
      reason:
        access === "all"
          ? "access_all"
          : access === "listed"
            ? "access_listed"
            : access === "unknown"
              ? "access_unknown"
              : null,
    },
    // #2066: a moderator is never routed to.
    chat: {
      offered: !moderator,
      reason: moderator ? "moderator" : null,
    },
    default: {
      offered: !moderator,
      reason: moderator ? "moderator" : null,
    },
  };
}

/** The first meaning the dialog can offer, in the order it lists them. */
export function firstOffered(
  meanings: ReturnType<typeof meaningsFor>,
): ChannelMeaning | null {
  const order: ChannelMeaning[] = ["access", "chat", "default"];
  return order.find((meaning) => meanings[meaning].offered) ?? null;
}
