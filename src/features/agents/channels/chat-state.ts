import type { AdminChannelDto, ChannelsListDto } from "@/lib/core/channels";

/**
 * A binding on a key its channel does not list is one of two things. The
 * channel still runs and has not had a message in that chat yet: the
 * binding routes, the chat is only quiet. Or nothing serves the
 * channel type any more: the binding is stale and can only be removed.
 */
export function isQuietChat(
  channel: Pick<AdminChannelDto, "stale" | "channel_type">,
  list: Pick<ChannelsListDto, "directory_types"> | undefined,
): boolean {
  return (
    channel.stale &&
    (list?.directory_types ?? []).includes(channel.channel_type)
  );
}

/** Nothing serves the channel type of this binding any more. */
export function isStaleBinding(
  channel: Pick<AdminChannelDto, "stale" | "channel_type">,
  list: Pick<ChannelsListDto, "directory_types"> | undefined,
): boolean {
  return channel.stale && !isQuietChat(channel, list);
}
