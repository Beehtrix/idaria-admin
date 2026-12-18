"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

import { Hint, Select, Skeleton, Status, TextLink } from "@/components/ui";
import type {
  AgentDirectoryEntry,
  AvailableAgents,
} from "@/lib/core/available-agents";
import type { Resource } from "@/lib/use-resource";

import { AgentAvatar } from "./agent-avatar";
import { headerNoticeKey, isNoAgentRuntime } from "./chat-send";

/** A pinned agent that left the directory is still shown, by its slug. */
function entryFor(
  slug: string,
  agents: readonly AgentDirectoryEntry[],
): AgentDirectoryEntry {
  return (
    agents.find((agent) => agent.slug === slug) ?? {
      slug,
      name: slug,
      avatarUrl: null,
      shortDescription: null,
      blueprint: "standard",
      reach: null,
      isDefault: false,
    }
  );
}

function AgentName({ agent }: { agent: AgentDirectoryEntry }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-8">
      <AgentAvatar name={agent.name} url={agent.avatarUrl} />
      <span className="overflow-hidden text-ellipsis whitespace-nowrap">
        {agent.name}
      </span>
    </span>
  );
}

/** Read-only: the pinned agent, or the only one there is. */
function FixedAgent({
  agent,
  label,
  hint,
}: {
  agent: AgentDirectoryEntry;
  label: string;
  hint: string;
}) {
  return (
    <span
      className="inline-flex items-center gap-8 text-13 leading-[1.45] text-meta"
      title={hint}
    >
      {label}
      <Link
        href={`/agents/all/${encodeURIComponent(agent.slug)}`}
        className="text-14 text-ink"
      >
        <AgentName agent={agent} />
      </Link>
      <span className="sr-only">{hint}</span>
    </span>
  );
}

function Picker({
  agents,
  pinned,
  bound,
  selected,
  onSelect,
}: {
  agents: Resource<AvailableAgents>;
  pinned: string | undefined;
  bound: boolean;
  selected: string | undefined;
  onSelect: (slug: string) => void;
}) {
  const t = useTranslations("workbench");
  if (isNoAgentRuntime(agents.error)) {
    return (
      <span className="inline-flex flex-wrap items-center gap-8">
        <Hint>{t("recovery.none_body")}</Hint>
        <TextLink href="/system/llm">{t("recovery.open_llm")}</TextLink>
      </span>
    );
  }
  if (agents.error) {
    return (
      <span className="inline-flex items-center gap-8">
        <Hint>{t("agent.unavailable")}</Hint>
        <TextLink onClick={() => void agents.reload()}>
          {t("button.reload")}
        </TextLink>
      </span>
    );
  }
  if (!agents.data) return <Skeleton height={12} width={160} />;
  const list = agents.data.agents;
  if (pinned) {
    return (
      <FixedAgent
        agent={entryFor(pinned, list)}
        label={t("agent.pinned")}
        hint={t("agent.pinned_hint")}
      />
    );
  }
  // After the first turn the pick no longer applies; never show a guess.
  if (bound) return <Hint>{t("agent.pinned_unknown")}</Hint>;
  const noticeKey = headerNoticeKey(agents.data.defaultNotice, list.length);
  const notice = noticeKey ? t(`agent.notice.${noticeKey}`) : null;
  if (list.length === 0) {
    return (
      <span className="inline-flex flex-wrap items-center gap-8">
        <Hint>{notice ?? t("agent.none")}</Hint>
        <TextLink href="/agents/all">{t("agent.open_list")}</TextLink>
      </span>
    );
  }
  const only = list.length === 1 ? list[0] : undefined;
  if (only) {
    return (
      <FixedAgent
        agent={only}
        label={t("agent.only")}
        hint={t("agent.only_hint")}
      />
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-8">
      <Select
        aria-label={t("agent.label")}
        className="w-260"
        value={selected}
        placeholder={t("agent.choose")}
        onChange={onSelect}
        options={list.map((agent) => ({
          value: agent.slug,
          label: <AgentName agent={agent} />,
          text: agent.name,
          description:
            [
              agent.shortDescription,
              agent.isDefault ? t("agent.default") : null,
            ]
              .filter(Boolean)
              .join(" · ") || undefined,
        }))}
      />
      {!selected && notice && <Hint>{notice}</Hint>}
    </span>
  );
}

export function ChatHeader({
  compact = false,
  title,
  pinned,
  bound,
  agents,
  selected,
  onSelect,
}: {
  /** Popover: the frame already says what this is. */
  compact?: boolean;
  title: string;
  /** Set after the first turn: the session stays bound to this agent. */
  pinned: string | undefined;
  /** The session has turns: its agent is fixed, known or not. */
  bound: boolean;
  /** The agents available to this person in the web chat (`channel=web`). */
  agents: Resource<AvailableAgents>;
  selected: string | undefined;
  onSelect: (slug: string) => void;
}) {
  const t = useTranslations("workbench");
  return (
    <div className="flex flex-wrap items-center gap-12">
      <span className="min-w-0 overflow-hidden text-18 font-medium text-ellipsis whitespace-nowrap text-ink">
        {title}
      </span>
      <Picker
        agents={agents}
        pinned={pinned}
        bound={bound}
        selected={selected}
        onSelect={onSelect}
      />
      {!compact && (
        <>
          <span className="flex-1" />
          <Status tone="warn">{t("title.debug_tool")}</Status>
        </>
      )}
    </div>
  );
}
