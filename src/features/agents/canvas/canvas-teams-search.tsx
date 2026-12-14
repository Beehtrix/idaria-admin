"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Field,
  Hint,
  SearchInput,
  Select,
  Stack,
  TextLink,
} from "@/components/ui";
import type { TeamsTargetListingUnavailable } from "@/lib/core/agents";

import { chatOptionLabel } from "../detail/teams-chat-search";
import { useChatSearch, useTeamsTargets } from "../detail/use-teams-targets";
import type { PickedChat } from "./canvas-dialogs";

const SIGN_IN_HREF = "/access/auth#teams";
const SIGN_IN_REASONS: readonly TeamsTargetListingUnavailable[] = [
  "sign_in_required",
  "sign_in_expired",
  "scope_missing",
];

const CHAT_TYPE_KEY = {
  group: "group",
  oneOnOne: "one_on_one",
  meeting: "meeting",
} as const;

/** A finished search never ends in these two; they read as a failed lookup. */
function reasonKey(reason: TeamsTargetListingUnavailable) {
  return reason === "loading" || reason === "not_requested"
    ? "lookup_failed"
    : reason;
}

/**
 * Finds a Teams chat the channel has not reported: the chats the instance's
 * bots are in, and a search over the tenant. A chat's id is the key the
 * channel holds the chat under.
 */
export function CanvasTeamsSearch({
  slug,
  reportedKeys,
  disabled,
  onPick,
}: {
  /** Any agent: the directory is the tenant's, the route hangs on an agent. */
  slug: string;
  /** Chats the dialog lists already. */
  reportedKeys: readonly string[];
  disabled: boolean;
  onPick: (chat: PickedChat) => void;
}) {
  const t = useTranslations("agent_canvas");
  const [text, setText] = useState("");
  const targets = useTeamsTargets(slug);
  const search = useChatSearch(slug, text);
  const known = (targets.data?.recent ?? []).filter(
    (chat) => !reportedKeys.includes(chat.id),
  );
  const found =
    search.phase === "done" && search.chats.available ? search.chats.items : [];

  return (
    <Stack gap={12}>
      {known.length > 0 && (
        <Field label={t("teams_search.known_label")}>
          <Select
            searchable
            value=""
            disabled={disabled}
            placeholder={t("teams_search.results_placeholder")}
            options={known.map((chat) => ({
              value: chat.id,
              label: chat.label ?? chat.id,
              text: chat.label ?? chat.id,
              description: t(
                `teams_search.chat_type.${chat.kind === "one-on-one-chat" ? "one_on_one" : "group"}`,
              ),
            }))}
            onChange={(id) => {
              const chat = known.find((entry) => entry.id === id);
              onPick({ key: id, label: chat?.label ?? id, source: "known" });
            }}
          />
        </Field>
      )}
      <Stack gap={6}>
        <SearchInput
          label={t("teams_search.label")}
          disabled={disabled}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        {search.phase === "idle" && <Hint>{t("teams_search.hint")}</Hint>}
        {search.phase === "searching" && (
          <Hint>{t("teams_search.searching", { query: search.query })}</Hint>
        )}
        {search.phase === "done" && !search.chats.available && (
          <>
            <Hint>
              {t(`teams_search.unavailable.${reasonKey(search.chats.reason)}`, {
                scope: "Chat.ReadBasic",
              })}
            </Hint>
            {SIGN_IN_REASONS.includes(search.chats.reason) && (
              <TextLink href={SIGN_IN_HREF} icon="arrow-right">
                {t("teams_search.sign_in_link")}
              </TextLink>
            )}
          </>
        )}
        {search.phase === "done" &&
          search.chats.available &&
          found.length === 0 && (
            <Hint>{t("teams_search.none", { query: search.query })}</Hint>
          )}
      </Stack>
      {search.phase === "done" && found.length > 0 && (
        <Field label={t("teams_search.results", { query: search.query })}>
          <Select
            searchable
            value=""
            disabled={disabled}
            placeholder={t("teams_search.results_placeholder")}
            options={found.map((chat) => ({
              value: chat.id,
              label: chatOptionLabel(chat),
              text: chatOptionLabel(chat),
              description: t(
                `teams_search.chat_type.${CHAT_TYPE_KEY[chat.chatType]}`,
              ),
            }))}
            onChange={(id) => {
              const chat = found.find((entry) => entry.id === id);
              onPick({
                key: id,
                label: chat ? chatOptionLabel(chat) : id,
                source: "found",
              });
              setText("");
            }}
          />
        </Field>
      )}
    </Stack>
  );
}
