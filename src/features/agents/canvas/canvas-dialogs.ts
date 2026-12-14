import { type AdminAgentDto, isModeratorAgent } from "@/lib/core/agents";
import type { ChannelsListDto } from "@/lib/core/channels";

import { isStaleBinding } from "../channels/chat-state";
import type { CanvasGraph, SystemData } from "./canvas-model";

/** Select value of „a key the channel has not reported yet“. */
export const OTHER_KEY = "\u0000other";

export const CHANNEL_KEY_MAX = 500;
export const CHANNEL_TYPE_MAX = 64;

/** Channel type whose chats the tenant search finds. */
export const TEAMS_CHANNEL_TYPE = "teams";

/**
 * Where a chat comes from: the channel reported it, a bot of the
 * instance holds a reference in it, or the tenant search found it.
 */
export type ChatSource = "reported" | "known" | "found";

/** A Teams chat picked outside the channel's own list. */
export type PickedChat = {
  key: string;
  label: string;
  source: Exclude<ChatSource, "reported">;
};

export type ChatChoice = {
  key: string;
  label: string;
  source: ChatSource;
  /** Slug the chat is bound to today. */
  boundSlug: string | null;
  boundName: string | null;
};

/** Agents a binding or a plugin can name: a moderator takes neither. */
export function linkableAgents(
  agents: readonly AdminAgentDto[],
): AdminAgentDto[] {
  return agents.filter((agent) => !isModeratorAgent(agent));
}

/** Channel types a binding can name, as the canvas draws them. */
export function channelTypesOf(graph: CanvasGraph): string[] {
  return graph.nodes.flatMap((node) =>
    node.type === "channel" ? [node.data.channelType] : [],
  );
}

/**
 * The chats of a channel type a binding can name: the ones the
 * channel lists and the quiet ones. A stale binding cannot be bound again.
 */
export function chatChoices(
  channels: ChannelsListDto | undefined,
  channelType: string,
): ChatChoice[] {
  return (channels?.channels ?? [])
    .filter(
      (channel) =>
        channel.channel_type === channelType &&
        !isStaleBinding(channel, channels),
    )
    .map((channel) => ({
      key: channel.channel_key,
      label: channel.label || channel.channel_key,
      source: "reported" as const,
      boundSlug: channel.bound_agent_slug,
      boundName: channel.bound_agent_name ?? channel.bound_agent_slug,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The channel's chats plus the picked chats it has not reported. A
 * picked chat can carry a binding all the same: one the channel stopped
 * reporting keeps its row.
 */
export function withPickedChats(
  reported: readonly ChatChoice[],
  picked: readonly PickedChat[],
  channels: ChannelsListDto | undefined,
  channelType: string,
): ChatChoice[] {
  const taken = new Set(reported.map((choice) => choice.key));
  const extra = picked.flatMap((chat) => {
    if (taken.has(chat.key)) return [];
    taken.add(chat.key);
    const row = channels?.channels.find(
      (channel) =>
        channel.channel_type === channelType &&
        channel.channel_key === chat.key,
    );
    return [
      {
        ...chat,
        boundSlug: row?.bound_agent_slug ?? null,
        boundName: row?.bound_agent_name ?? row?.bound_agent_slug ?? null,
      },
    ];
  });
  return [...reported, ...extra];
}

/** Plugins that can be granted: a plugin without a package runs nowhere. */
export function grantablePlugins(graph: CanvasGraph): SystemData[] {
  return graph.nodes.flatMap((node) =>
    node.type === "system" && node.data.type === "plugin" && !node.data.missing
      ? [node.data]
      : [],
  );
}

/** The agent holds the plugin, switched on. */
export function holdsPlugin(
  agent: AdminAgentDto | undefined,
  pluginId: string,
): boolean {
  return (
    agent?.plugins.some((row) => row.id === pluginId && row.enabled) ?? false
  );
}

/** What the binding dialog writes, or `null` while something is missing. */
export function bindingInput(form: {
  channelType: string;
  chat: string;
  otherKey: string;
  agentSlug: string;
}): { channelType: string; channelKey: string; agentSlug: string } | null {
  const channelType = form.channelType.trim();
  const channelKey =
    form.chat === OTHER_KEY || form.chat === ""
      ? form.otherKey.trim()
      : form.chat;
  if (!channelType || !channelKey || !form.agentSlug) return null;
  return { channelType, channelKey, agentSlug: form.agentSlug };
}
