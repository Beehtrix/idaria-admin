"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  Modal,
  Select,
  Stack,
  TextInput,
} from "@/components/ui";
import type { AdminAgentDto } from "@/lib/core/agents";
import type { ChannelsListDto } from "@/lib/core/channels";

import {
  bindingInput,
  CHANNEL_KEY_MAX,
  CHANNEL_TYPE_MAX,
  chatChoices,
  OTHER_KEY,
  type PickedChat,
  TEAMS_CHANNEL_TYPE,
  withPickedChats,
} from "./canvas-dialogs";
import { channelTypeLabel } from "./canvas-nodes";
import { CanvasTeamsSearch } from "./canvas-teams-search";

export type BindPrefill = {
  channelType?: string;
  channelKey?: string;
  agentSlug?: string;
};

/**
 * Binds a chat to an orchestrator without drawing: also one the
 * channel has not reported yet, by its key.
 */
export function CanvasBindModal({
  channels,
  channelTypes,
  agents,
  prefill,
  errorText,
  onSubmit,
  onClose,
}: {
  channels: ChannelsListDto | undefined;
  channelTypes: readonly string[];
  /** Agents a binding can name. */
  agents: readonly AdminAgentDto[];
  prefill: BindPrefill;
  errorText: (cause: unknown) => string;
  /** Rejects with the cause when the write fails. */
  onSubmit: (
    channelType: string,
    channelKey: string,
    agentSlug: string,
  ) => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations("agent_canvas");
  const tGlobal = useTranslations("global");
  const [channelType, setChannelType] = useState(
    prefill.channelType ?? channelTypes[0] ?? "",
  );
  const [chat, setChat] = useState(prefill.channelKey ?? "");
  const [otherKey, setOtherKey] = useState("");
  const [picked, setPicked] = useState<readonly PickedChat[]>([]);
  const [agentSlug, setAgentSlug] = useState(prefill.agentSlug ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reported = chatChoices(channels, channelType);
  const choices = withPickedChats(reported, picked, channels, channelType);
  // The directory is the tenant's; the route only needs an agent that exists.
  const searchSlug =
    channelType === TEAMS_CHANNEL_TYPE ? agents[0]?.slug : undefined;
  const typed = choices.length === 0 || chat === OTHER_KEY;
  const input = bindingInput({
    channelType,
    chat: choices.length === 0 ? OTHER_KEY : chat,
    otherKey,
    agentSlug,
  });
  // Known before an orchestrator is chosen: the hint under the field needs it.
  const current = choices.find((choice) => choice.key === chat);
  const rebinds =
    current?.boundSlug != null && current.boundSlug !== input?.agentSlug;

  function pick(chat: PickedChat) {
    setPicked((before) => [...before, chat]);
    setChat(chat.key);
  }

  async function submit() {
    if (!input) return;
    setBusy(true);
    setError(null);
    await onSubmit(input.channelType, input.channelKey, input.agentSlug).catch(
      (cause: unknown) => setError(errorText(cause)),
    );
    setBusy(false);
  }

  return (
    <Modal
      open
      width={520}
      onClose={busy ? undefined : onClose}
      title={t("bind.title")}
      description={t("bind.description")}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {tGlobal("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!input}
            loading={busy}
            onClick={() => void submit()}
          >
            {t("bind.submit")}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        <Field label={t("bind.channel")} required>
          {channelTypes.length > 0 ? (
            <Select
              value={channelType}
              disabled={busy}
              options={channelTypes.map((value) => ({
                value,
                label: channelTypeLabel(value),
                description: value,
              }))}
              onChange={(next) => {
                setChannelType(next);
                setChat("");
                setOtherKey("");
                setPicked([]);
              }}
            />
          ) : (
            <TextInput
              mono
              value={channelType}
              maxLength={CHANNEL_TYPE_MAX}
              disabled={busy}
              onChange={(event) => setChannelType(event.target.value)}
            />
          )}
        </Field>
        {choices.length > 0 && (
          <Field label={t("bind.chat")} required>
            <Select
              searchable
              value={chat}
              disabled={busy}
              placeholder={t("bind.chat_placeholder")}
              options={[
                ...choices.map((choice) => ({
                  value: choice.key,
                  label: choice.label,
                  text: choice.label,
                  description: choice.boundName
                    ? t("bind.bound_to", { agent: choice.boundName })
                    : choice.source === "reported"
                      ? t("bind.unbound")
                      : t(`teams_search.source.${choice.source}`),
                })),
                {
                  value: OTHER_KEY,
                  label: t("bind.other"),
                  text: t("bind.other"),
                  description: t("bind.other_hint"),
                },
              ]}
              onChange={setChat}
            />
            {current?.source === "found" && (
              <Hint>{t("teams_search.takes_effect")}</Hint>
            )}
          </Field>
        )}
        {searchSlug && (
          <CanvasTeamsSearch
            slug={searchSlug}
            reportedKeys={choices.map((choice) => choice.key)}
            disabled={busy}
            onPick={pick}
          />
        )}
        {typed && (
          <Field
            label={t("bind.key")}
            required
            hint={t(
              choices.length === 0 ? "bind.key_hint_empty" : "bind.key_hint",
            )}
          >
            <TextInput
              mono
              value={otherKey}
              maxLength={CHANNEL_KEY_MAX}
              disabled={busy}
              onChange={(event) => setOtherKey(event.target.value)}
            />
          </Field>
        )}
        <Field label={t("node.agent")} required>
          <Select
            searchable
            value={agentSlug}
            disabled={busy}
            placeholder={
              agents.length === 0
                ? t("dialog.agent_none")
                : t("dialog.agent_placeholder")
            }
            options={agents.map((agent) => ({
              value: agent.slug,
              label: agent.name,
              text: agent.name,
              description:
                agent.status === "enabled"
                  ? agent.slug
                  : `${agent.slug} · ${t("node.disabled")}`,
            }))}
            onChange={setAgentSlug}
          />
        </Field>
        {/* Only Teams reports a room's members to the kernel (ADR 0389). */}
        {channelType === TEAMS_CHANNEL_TYPE && (
          <Hint>{t("bind.room_access_hint")}</Hint>
        )}
        {rebinds && current?.boundName && (
          <InlineNotice
            tone="info"
            title={t("bind.rebind_title", { agent: current.boundName })}
          >
            {t("bind.rebind_body")}
          </InlineNotice>
        )}
        {error && <ErrorBlock what={error} />}
      </Stack>
    </Modal>
  );
}
