import type { AdminAgentDto } from "@/lib/core/agents";
import {
  moderationEnginePluginId,
  type ModerationEngineStatus,
} from "@/lib/core/moderators";

export type ModeratorTeamsState =
  | "loading"
  | "ready"
  | "missing"
  | "provisioning"
  | "failed"
  /** The identity store is not wired, or the read failed. */
  | "unknown";

export type ModerationEngineLoad =
  | { phase: "loading" }
  | { phase: "failed" }
  | { phase: "loaded"; status: ModerationEngineStatus };

/** The moderator's grant row for the instance's engine. */
export type EngineGrantState =
  "attached" | "disabled" | "missing" | "no_engine";

export function engineGrantState(
  agent: Pick<AdminAgentDto, "plugins">,
  engine: ModerationEngineLoad,
): EngineGrantState {
  if (engine.phase !== "loaded") return "no_engine";
  const pluginId = moderationEnginePluginId(engine.status);
  if (pluginId === null) return "no_engine";
  const row = agent.plugins.find((plugin) => plugin.id === pluginId);
  if (!row) return "missing";
  return row.enabled ? "attached" : "disabled";
}

/**
 * #2066: the channels a moderator can work on. Teams when its own Teams
 * identity is installed, and every other channel the kernel routes an own
 * bot of it on. `ready` = at least one.
 */
export function moderatorChannels(
  agent: Pick<AdminAgentDto, "own_bot_channels">,
  teams: ModeratorTeamsState,
): { ready: boolean; channels: string[] } {
  const others = (agent.own_bot_channels ?? []).filter(
    (channel) => channel !== "teams",
  );
  const channels = [...(teams === "ready" ? ["teams"] : []), ...others];
  return { ready: channels.length > 0, channels };
}

// Product names, the same in every language.
const CHANNEL_LABELS: Readonly<Record<string, string>> = {
  teams: "Microsoft Teams",
  slack: "Slack",
  discord: "Discord",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
};

export function channelLabel(channelType: string): string {
  return CHANNEL_LABELS[channelType] ?? channelType;
}

/** Ready on one bot, engine usable and attached. */
export function isModeratorReady(
  agent: Pick<AdminAgentDto, "plugins" | "own_bot_channels">,
  teams: ModeratorTeamsState,
  engine: ModerationEngineLoad,
): boolean {
  return (
    moderatorChannels(agent, teams).ready &&
    engine.phase === "loaded" &&
    engine.status.state === "ready" &&
    engineGrantState(agent, engine) === "attached"
  );
}
