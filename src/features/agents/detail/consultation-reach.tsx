"use client";

import { useTranslations } from "next-intl";

import { Hint } from "@/components/ui";

/**
 * ADR 0379 — where a consultation of this agent takes effect: it answers as
 * itself or is not asked. Always in the web chat, elsewhere only in groups its
 * own bot is in.
 */
export function ConsultationReach({
  name,
  ownChannels,
}: {
  name: string;
  /** Channel types with an own bot; `undefined` = the middleware names none. */
  ownChannels: readonly string[] | undefined;
}) {
  const t = useTranslations("agent_detail");
  if (ownChannels === undefined) return null;
  const channels = ownChannels.map((type) =>
    t.has(`bot.channel.${type}`) ? t(`bot.channel.${type}`) : type,
  );
  return (
    <Hint>
      {channels.length === 0
        ? t("consultation.reach_web_only", { agent: name })
        : t("consultation.reach_channels", {
            agent: name,
            channels: channels.join(", "),
          })}
    </Hint>
  );
}
