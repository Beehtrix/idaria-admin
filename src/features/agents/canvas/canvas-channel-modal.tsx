"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Checkbox,
  ErrorBlock,
  Hint,
  InlineNotice,
  Modal,
  Radio,
  RadioGroup,
  Stack,
} from "@/components/ui";
import { type AdminAgentDto, putDefaultAgentEntry } from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import {
  getConfigRevisions,
  saveAvailability,
} from "../detail/availability-logic";
import { useBroadReachConfirm } from "../shared/broad-reach";
import {
  channelAccess,
  type ChannelMeaning,
  firstOffered,
  meaningsFor,
  reachesNobody,
  withChannel,
} from "./canvas-channel-logic";
import { TEAMS_CHANNEL_TYPE } from "./canvas-dialogs";
import { channelTypeLabel } from "./canvas-nodes";

const MEANINGS: readonly ChannelMeaning[] = ["access", "chat", "default"];

/**
 * What a line from a channel to an agent means. Asked every time: „may use“,
 * „answers in a chat“ and „default in this channel“ are different
 * settings, and a line alone must not pick one. When routing needs a channel
 * the agent may not use yet, the dialog offers to allow it first, as a
 * visible step of its own.
 */
export function CanvasChannelModal({
  channelType,
  agent,
  errorText,
  onSaved,
  onChat,
  onClose,
}: {
  channelType: string;
  agent: AdminAgentDto;
  errorText: (cause: unknown) => string;
  /** After a write: the canvas reads everything again. */
  onSaved: () => Promise<void>;
  /** Hands over to the dialog that binds one chat. */
  onChat: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("agent_org");
  const tGlobal = useTranslations("global");
  const meanings = meaningsFor(agent, channelType);
  const [meaning, setMeaning] = useState<ChannelMeaning | null>(() =>
    firstOffered(meanings),
  );
  const missing = channelAccess(agent, channelType) === "missing";
  const [allowFirst, setAllowFirst] = useState(true);
  const [busy, setBusy] = useState(false);
  const broadReach = useBroadReachConfirm();
  const [error, setError] = useState<string | null>(null);
  // ADR 0277: the availability write carries the revision it was read at.
  const revisions = useResource(
    () => getConfigRevisions(agent.slug),
    [agent.slug],
  );
  const revision =
    revisions.data?.["availability"] ?? (revisions.data ? 0 : undefined);
  const channel = channelTypeLabel(channelType);

  async function allowChannel(): Promise<void> {
    const next = agent.availability
      ? withChannel(agent.availability, channelType)
      : null;
    if (!next) return;
    // The kernel may ask what a lead for everyone opens through its team.
    const saved = await broadReach.guard(agent.name, (confirm) =>
      saveAvailability(agent.slug, next, revision, confirm).then(() => true),
    );
    if (!saved) throw new Error(t("channel.reach_declined"));
  }

  async function submit() {
    if (meaning === null) return;
    setBusy(true);
    setError(null);
    const needsAccess = meaning === "access" || (missing && allowFirst);
    const failed = await (async () => {
      if (needsAccess) await allowChannel();
      if (meaning === "default") {
        await putDefaultAgentEntry({
          principal: null,
          channelType,
          agentSlug: agent.slug,
        });
      }
    })()
      .then(() => false)
      .catch((cause: unknown) => {
        setError(errorText(cause));
        return true;
      });
    if (needsAccess || meaning === "default") await onSaved();
    await revisions.reload();
    setBusy(false);
    if (failed) return;
    if (meaning === "chat") onChat();
    else onClose();
  }

  return (
    <Modal
      open
      width={520}
      onClose={busy ? undefined : onClose}
      title={t("channel.title", { channel, agent: agent.name })}
      description={t("channel.description")}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {tGlobal("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={meaning === null}
            loading={busy}
            onClick={() => void submit()}
          >
            {t(meaning === "chat" ? "channel.submit_chat" : "channel.submit")}
          </Button>
        </>
      }
    >
      {broadReach.dialog}
      <Stack gap={16}>
        <RadioGroup
          aria-label={t("channel.title", { channel, agent: agent.name })}
          value={meaning ?? undefined}
          onChange={(value) => setMeaning(value as ChannelMeaning)}
          disabled={busy}
        >
          {MEANINGS.map((entry) => (
            <Radio
              key={entry}
              value={entry}
              disabled={!meanings[entry].offered}
              label={t(`channel.${entry}`, { channel })}
              description={
                meanings[entry].reason
                  ? t(`channel.reason.${meanings[entry].reason}`)
                  : t(`channel.${entry}_hint`, { channel })
              }
            />
          ))}
        </RadioGroup>
        {missing && meaning !== null && meaning !== "access" && (
          <Checkbox
            checked={allowFirst}
            disabled={busy}
            onChange={(event) => setAllowFirst(event.target.checked)}
            label={t("channel.allow_first", { channel })}
            description={t("channel.allow_first_hint")}
          />
        )}
        {/* Only Teams reports a room's members to the kernel (ADR 0389). */}
        {meaning === "chat" && channelType === TEAMS_CHANNEL_TYPE && (
          <Hint>{t("channel.chat_room_hint")}</Hint>
        )}
        {reachesNobody(agent) && (
          <InlineNotice tone="warn" title={t("channel.nobody_title")}>
            {t("channel.nobody_body")}
          </InlineNotice>
        )}
        {error && <ErrorBlock what={error} />}
      </Stack>
    </Modal>
  );
}
