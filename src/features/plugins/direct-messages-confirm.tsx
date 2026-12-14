"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";

import { ConfirmDialog, Prose, Stack } from "@/components/ui";
import { listAdminAgents } from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import { channelName } from "./channel-names";
import type { PolicyDraft, ReachConfirmation } from "./direct-messages-policy";
import { countActiveDirectoryPeople } from "./directory-lookup";

type PeopleCount =
  { state: "loading" | "unknown" } | { state: "known"; count: number };

/** The active people in the directory, read each time the dialog opens
 *  (the open dialog mounts anew). */
function useActivePeople(): PeopleCount {
  const [count, setCount] = useState<PeopleCount>({ state: "loading" });
  useEffect(() => {
    let live = true;
    void countActiveDirectoryPeople()
      .then((total) => {
        if (live) setCount({ state: "known", count: total });
        return total;
      })
      .catch(() => {
        if (live) setCount({ state: "unknown" });
      });
    return () => {
      live = false;
    };
  }, []);
  return count;
}

/**
 * ADR-0420 — the confirmation before a save that lets the plugin reach
 * more of the directory: the whole directory newly granted (level 2), or a
 * directory grant widened by agents, channels or limits (level 1). Names
 * how many active people, which agents and channels, and the limits.
 */
type DialogProps = {
  reach: ReachConfirmation | null;
  draft: PolicyDraft | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ReachConfirmDialog({ reach, draft, ...rest }: DialogProps) {
  if (!reach || !draft) return null;
  return <OpenReachConfirm reach={reach} draft={draft} {...rest} />;
}

function OpenReachConfirm({
  reach,
  draft,
  busy,
  onConfirm,
  onCancel,
}: Omit<DialogProps, "reach" | "draft"> & {
  reach: ReachConfirmation;
  draft: PolicyDraft;
}) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const people = useActivePeople();
  const agents = useResource(() => listAdminAgents(), []);
  const agentName = useMemo(() => {
    const list = agents.data?.agents ?? [];
    return (slug: string) =>
      list.find((agent) => agent.slug === slug)?.name ?? slug;
  }, [agents.data]);

  const widened = reach.kind === "widened" ? reach : null;
  const changes = widened
    ? [
        ...(widened.addedAgents.length > 0
          ? [
              t("direct_messages.confirm_added_agents", {
                agents: format.list(widened.addedAgents.map(agentName)),
              }),
            ]
          : []),
        ...(widened.addedChannels.length > 0
          ? [
              t("direct_messages.confirm_added_channels", {
                channels: format.list(widened.addedChannels.map(channelName)),
              }),
            ]
          : []),
        ...(widened.perRecipient
          ? [
              t(
                "direct_messages.confirm_raised_per_recipient",
                widened.perRecipient,
              ),
            ]
          : []),
        ...(widened.total
          ? [t("direct_messages.confirm_raised_total", widened.total)]
          : []),
      ]
    : [];

  return (
    <ConfirmDialog
      open
      level={widened ? 1 : 2}
      tone="warn"
      title={t(
        widened
          ? "direct_messages.confirm_widen_title"
          : "direct_messages.confirm_title",
      )}
      confirmLabel={t(
        widened
          ? "direct_messages.confirm_widen_action"
          : "direct_messages.confirm_action",
      )}
      confirmVariant="primary"
      acknowledgeLabel={t("direct_messages.confirm_acknowledge")}
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
      onClose={onCancel}
    >
      <Stack gap={8}>
        {changes.length > 0 && (
          <Prose>
            {t("direct_messages.confirm_widen_lead", {
              changes: format.list(changes),
            })}
          </Prose>
        )}
        <Prose>
          {t("direct_messages.confirm_body", {
            peopleState: people.state,
            people: people.state === "known" ? people.count : 0,
            agentCount: draft.agents.length,
            agents: format.list(draft.agents.map(agentName)),
            channels: format.list(draft.channelTypes.map(channelName)),
            perRecipient: draft.dailyLimitPerRecipient,
            total: draft.dailyLimitTotal ?? 0,
          })}
        </Prose>
      </Stack>
    </ConfirmDialog>
  );
}
