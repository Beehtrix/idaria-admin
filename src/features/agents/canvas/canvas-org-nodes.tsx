"use client";

import { Handle, type NodeProps, Position } from "@xyflow/react";
import { useTranslations } from "next-intl";
import { useContext } from "react";

import { Status } from "@/components/ui";
import { cn } from "@/lib/cn";

import { AGENT_IN, AGENT_OUT, CONSULT_IN, CONSULT_OUT } from "./canvas-model";
import {
  type AgentNode,
  AgentNodeView,
  CanvasViewContext,
  CARD,
  CardAction,
  CardDetail,
  cardFrame,
  CardHead,
  CardTitle,
  CATEGORY,
  type EntryNode,
  HANDLE,
  HIDDEN_HANDLE,
} from "./canvas-nodes";
import { ENTRY_OUT, ENTRY_PREVIEW } from "./canvas-org-model";
import { PersonCard } from "./canvas-person-card";

/**
 * What starts an agent without a person writing: its triggers or its
 * routines, one card per agent and kind. Read-only here; they are kept on
 * their own pages.
 */
function EntryNodeView({ data, selected }: NodeProps<EntryNode>) {
  const t = useTranslations("agent_org");
  const rest = data.count - Math.min(data.names.length, ENTRY_PREVIEW);
  const preview = [
    ...data.names,
    ...(rest > 0 ? [t("entry.more", { count: rest })] : []),
  ].join(", ");
  return (
    <>
      <div
        title={preview}
        className={cn(
          CARD,
          CATEGORY.channel.bar,
          // Takes the pointer back: a click here is not a click on the canvas.
          "pointer-events-auto flex flex-col gap-4 px-12 py-10",
          cardFrame(selected),
        )}
      >
        <CardHead
          icon={data.kind === "trigger" ? "flag" : "clock"}
          category="channel"
          kind={t(`entry.${data.kind}`, { count: data.count })}
          aside={
            data.paused > 0 ? (
              <Status tone="rest" size={12}>
                {t("entry.paused", { count: data.paused })}
              </Status>
            ) : null
          }
        />
        <CardTitle>{data.agentName}</CardTitle>
        <CardDetail>{preview}</CardDetail>
      </div>
      <Handle
        id={ENTRY_OUT}
        type="source"
        position={Position.Right}
        isConnectable={false}
        className={HIDDEN_HANDLE}
      />
    </>
  );
}

/**
 * An agent in the org chart: a colleague's card with picture, name and area,
 * not a configuration node. The tree's lines enter at the head and leave at
 * the foot; what reaches the agent comes from the left, what it reaches
 * leaves to the right.
 */
function PersonNodeView({ id, data, selected }: NodeProps<AgentNode>) {
  const t = useTranslations("agent_canvas");
  const to = useTranslations("agent_org");
  const {
    locked,
    openSettings,
    openPermissions,
    testChat,
    busyAgents,
    focus,
    identities,
    drafts,
  } = useContext(CanvasViewContext);
  const tw = useTranslations("agent_workforce");
  // A workforce plan's agent: drawn like a colleague, marked as not written.
  const draft = drafts?.get(data.slug);
  const identity = identities.get(data.slug);
  const place = data.moderator ? t("node.moderator") : data.area;
  const ring = cn(HANDLE, CATEGORY.agent.ring);
  const label = place
    ? to("person.label", { name: data.name, place })
    : data.name;
  return (
    <>
      <Handle
        id={CONSULT_IN}
        type="target"
        position={Position.Top}
        isConnectable={!locked}
        className={ring}
      />
      <Handle
        id={AGENT_IN}
        type="target"
        position={Position.Left}
        isConnectable={!locked}
        className={ring}
      />
      <PersonCard
        name={data.name}
        place={place}
        pictureUrl={identity?.avatarUrl ?? null}
        accentColor={identity?.accentColor}
        // A draft's name says whether the agent is new or an existing one changes.
        label={draft ? tw(`card.draft_name_${draft}`, { label }) : label}
        selected={selected || focus === data.slug}
        dimmed={!data.enabled}
        variant={draft ? "draft" : "agent"}
        state={
          draft ? (
            <Status tone={draft === "new" ? "ok" : "neutral"} size={12}>
              {tw(`card.draft_${draft}`)}
            </Status>
          ) : busyAgents.has(data.slug) ? (
            <span className="animate-halo font-medium text-ink">
              {t("node.working")}
            </span>
          ) : !data.enabled ? (
            <Status tone="rest" size={12}>
              {t("node.disabled")}
            </Status>
          ) : null
        }
        // An agent the plan has not written yet has nothing to open.
        actions={
          draft === "new" ? undefined : (
            <>
              <CardAction
                icon="key"
                label={to("permissions.open")}
                onClick={() => openPermissions(data.slug)}
              />
              {data.enabled && !data.moderator && (
                <CardAction
                  icon="play"
                  label={t("node.test_chat")}
                  onClick={() => testChat(data.slug)}
                />
              )}
              <CardAction
                icon="dots"
                label={t("node.settings")}
                onClick={() => openSettings(id)}
              />
            </>
          )
        }
      />
      <Handle
        id={AGENT_OUT}
        type="source"
        position={Position.Right}
        isConnectable={!locked}
        className={ring}
      />
      <Handle
        id={CONSULT_OUT}
        type="source"
        position={Position.Bottom}
        isConnectable={!locked}
        className={ring}
      />
    </>
  );
}

/** One agent, drawn as a person in the org chart and as a card in the columns. */
function AgentSwitch(props: NodeProps<AgentNode>) {
  const { layout } = useContext(CanvasViewContext);
  return layout === "org" ? (
    <PersonNodeView {...props} />
  ) : (
    <AgentNodeView {...props} />
  );
}

export const ORG_NODE_TYPES = {
  entry: EntryNodeView,
  agent: AgentSwitch,
};
