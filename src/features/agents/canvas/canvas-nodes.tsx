"use client";

import {
  Handle,
  type Node,
  type NodeProps,
  Position,
  useUpdateNodeInternals,
} from "@xyflow/react";
import { useTranslations } from "next-intl";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from "react";

import { Icon, type IconName, Status, TextLink } from "@/components/ui";
import { cn } from "@/lib/cn";

import type { CanvasIdentity } from "./canvas-api";
import {
  EXTERNAL_IN,
  EXTERNAL_OUT,
  type ExternalData,
  type StackData,
  type StackSide,
  UNLINKED,
} from "./canvas-fold";
import {
  AGENT_IN,
  AGENT_OUT,
  type AgentData,
  CHANNEL_HEAD,
  type ChannelData,
  chatHandle,
  CONSULT_IN,
  CONSULT_OUT,
  type SystemData,
  visibleChats,
} from "./canvas-model";
import type { EntryData } from "./canvas-org-model";

export type ChannelNode = Node<ChannelData, "channel">;
export type AgentNode = Node<AgentData, "agent">;
export type SystemNode = Node<SystemData, "system">;
export type StackNode = Node<StackData, "stack">;
export type ExternalNode = Node<ExternalData, "external">;
export type HeadingNode = Node<
  {
    column: HeadingColumn;
    /** The org chart names its rows itself (`agent_org.row.*`). */
    row?: "entries" | "agents" | "systems" | "externals";
  },
  "heading"
>;
export type EntryNode = Node<EntryData, "entry">;
export type CanvasNode =
  | ChannelNode
  | AgentNode
  | SystemNode
  | StackNode
  | ExternalNode
  | HeadingNode
  | EntryNode;

/**
 * How the canvas is drawn: three columns from left to right (connections),
 * or the org chart from top to bottom. The cards are the same; only where
 * their rings sit changes.
 */
export type CanvasLayout = "columns" | "org";

export type HeadingColumn = "channels" | "agents" | "systems" | "externals";

export type CanvasView = {
  layout: CanvasLayout;
  /** Channel nodes that list every chat. */
  expanded: ReadonlySet<string>;
  toggleExpanded: (nodeId: string) => void;
  /** Writes are running: nothing can be drawn. */
  locked: boolean;
  /** Opens the dialog that adds to a column. */
  add: (column: HeadingColumn) => void;
  /** Opens or closes an agent's folded channels or systems. */
  toggleFold: (side: StackSide, key: string) => void;
  /** Opens the settings of a card. */
  openSettings: (nodeId: string) => void;
  /** Opens what an agent may do and for whom. */
  openPermissions: (slug: string) => void;
  /** Starts a debug chat with an agent. */
  testChat: (slug: string) => void;
  /** Agents with something running right now. */
  busyAgents: ReadonlySet<string>;
  /** Org chart: the agent whose channels and systems are shown. */
  focus: string | null;
  /** Org chart: picture and role of each agent, by slug, as far as read. */
  identities: ReadonlyMap<string, CanvasIdentity>;
  /** Org chart: agents a workforce plan would create or change, not written yet. */
  drafts?: ReadonlyMap<string, "new" | "changed">;
};

export type Category = "channel" | "agent" | "system" | "external";

/** One colour per kind of card: its edge, its sign, its rings and its lines. */
export const CATEGORY: Record<
  Category,
  { text: string; bar: string; ring: string; mark: string }
> = {
  channel: {
    text: "text-category-channel",
    bar: "before:bg-category-channel",
    ring: "!border-category-channel",
    mark: "bg-category-channel",
  },
  agent: {
    text: "text-category-agent",
    bar: "before:bg-category-agent",
    ring: "!border-category-agent",
    mark: "bg-category-agent",
  },
  system: {
    text: "text-category-system",
    bar: "before:bg-category-system",
    ring: "!border-category-system",
    mark: "bg-category-system",
  },
  // Derived and read-only: it wears no colour of its own.
  external: {
    text: "text-meta",
    bar: "before:bg-line-strong",
    ring: "!border-line-strong",
    mark: "bg-line-strong",
  },
};

const COLUMN_CATEGORY: Record<HeadingColumn, Category> = {
  channels: "channel",
  agents: "agent",
  systems: "system",
  externals: "external",
};

export const CanvasViewContext = createContext<CanvasView>({
  layout: "columns",
  expanded: new Set(),
  toggleExpanded: () => undefined,
  locked: false,
  add: () => undefined,
  toggleFold: () => undefined,
  openSettings: () => undefined,
  openPermissions: () => undefined,
  testChat: () => undefined,
  busyAgents: new Set(),
  focus: null,
  identities: new Map(),
});

export function channelTypeLabel(type: string): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

// A ring, not a dot: a filled dot belongs to the agent.
export const HANDLE =
  "!h-11 !min-h-0 !w-11 !min-w-0 !rounded-pill !border-2 !border-solid !bg-ground after:absolute after:-inset-7 after:content-[''] hover:!border-ink";

// End of a line nobody draws: only the line itself shows it.
export const HIDDEN_HANDLE = "!h-8 !w-8 !min-w-0 !border-0 !opacity-0";

// The coloured edge is a stripe inside the card: rings sit on the frame.
export const CARD =
  "relative w-260 rounded-control text-left shadow-lit before:absolute before:top-10 before:bottom-10 before:left-0 before:w-3 before:rounded-pill before:content-['']";

export function cardFrame(selected: boolean | undefined) {
  return selected
    ? "border-[1.5px] border-ink bg-lit"
    : "border border-line-strong bg-surface";
}

export function CardHead({
  icon,
  kind,
  category,
  aside,
}: {
  icon: IconName;
  kind: string;
  category: Category;
  aside?: ReactNode;
}) {
  return (
    <span className="flex items-center gap-6">
      <Icon name={icon} size={13} className={CATEGORY[category].text} />
      <span className={cn("text-11 font-medium", CATEGORY[category].text)}>
        {kind}
      </span>
      <span className="flex-1" />
      {aside}
    </span>
  );
}

/** A small sign on a card that does something: never part of the drag. */
export function CardAction({
  icon,
  label,
  onClick,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="nodrag nopan -my-3 inline-flex h-20 w-20 shrink-0 cursor-pointer items-center justify-center rounded-small text-meta hover:bg-lit hover:text-ink"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <Icon name={icon} size={13} />
    </button>
  );
}

export function CardTitle({ children }: { children: ReactNode }) {
  return (
    <span className="overflow-hidden text-14 font-medium text-ellipsis whitespace-nowrap text-ink">
      {children}
    </span>
  );
}

export function CardDetail({ children }: { children: ReactNode }) {
  return (
    <span className="overflow-hidden font-mono text-11 text-ellipsis whitespace-nowrap text-meta">
      {children}
    </span>
  );
}

function ChannelNodeView({ id, data, selected }: NodeProps<ChannelNode>) {
  const t = useTranslations("agent_canvas");
  const { layout, expanded, toggleExpanded, locked, openSettings } =
    useContext(CanvasViewContext);
  const open = expanded.has(id);
  const rows = visibleChats(data.chats, open);
  const hidden = data.chats.length - rows.length;
  // The rings belong to rows: when the rows change, React Flow has to measure
  // them again, or a line to a new row finds no end. Not on mount: the first
  // measurement is React Flow's own, and the initial fit waits for all of it.
  const updateNodeInternals = useUpdateNodeInternals();
  const rowKeys = rows.map((row) => row.key).join("\n");
  const measuredKeys = useRef(rowKeys);
  useEffect(() => {
    if (measuredKeys.current === rowKeys) return;
    measuredKeys.current = rowKeys;
    updateNodeInternals(id);
  }, [id, rowKeys, updateNodeInternals]);
  return (
    <div
      className={cn(
        CARD,
        CATEGORY.channel.bar,
        "flex flex-col",
        cardFrame(selected),
      )}
    >
      <div className="relative flex flex-col gap-4 px-12 py-10">
        <CardHead
          icon="chat"
          category="channel"
          kind={t("node.channel")}
          aside={
            <>
              <span className="text-11 text-meta tabular-nums">
                {t("node.chats", { count: data.chats.length })}
              </span>
              <CardAction
                icon="dots"
                label={t("node.settings")}
                onClick={() => openSettings(id)}
              />
            </>
          }
        />
        <CardTitle>{channelTypeLabel(data.channelType)}</CardTitle>
        {/* In the org chart the channel itself is drawn to an agent from
            its head: a dialog asks whether that means „may use“, a
            chat or the default. In the columns only chats
            are drawn, and the head's ring is hidden. */}
        <Handle
          id={CHANNEL_HEAD}
          type="source"
          position={Position.Right}
          isConnectable={layout === "org" && !locked}
          className={
            layout === "org" ? cn(HANDLE, CATEGORY.channel.ring) : HIDDEN_HANDLE
          }
        />
      </div>
      {rows.map((row) => (
        <div
          key={row.key}
          title={row.key}
          className="relative flex h-30 items-center gap-8 border-t border-line px-12"
        >
          <span
            className={cn(
              "flex-1 overflow-hidden text-12 text-ellipsis whitespace-nowrap",
              row.stale ? "text-meta" : "text-text",
            )}
          >
            {row.label}
          </span>
          {(row.stale || row.unavailable) && (
            <Status tone="warn" size={12}>
              {t(row.stale ? "node.stale" : "node.unavailable")}
            </Status>
          )}
          {row.quiet && !row.unavailable && (
            <Status tone="rest" size={12}>
              {t("node.quiet")}
            </Status>
          )}
          <Handle
            id={chatHandle(row.key)}
            type="source"
            position={Position.Right}
            isConnectable={!locked && !row.stale}
            className={cn(HANDLE, CATEGORY.channel.ring)}
          />
        </div>
      ))}
      {data.chats.length > rows.length || open ? (
        <button
          type="button"
          className="nodrag nopan flex h-30 cursor-pointer items-center border-t border-line px-12 text-left text-12 text-meta hover:text-ink"
          onClick={() => toggleExpanded(id)}
        >
          {open ? t("node.show_less") : t("node.show_more", { count: hidden })}
        </button>
      ) : null}
    </div>
  );
}

export function AgentNodeView({ id, data, selected }: NodeProps<AgentNode>) {
  const t = useTranslations("agent_canvas");
  const { locked, openSettings, testChat, busyAgents } =
    useContext(CanvasViewContext);
  const busy = busyAgents.has(data.slug);
  // A moderator keeps its rings: a line to it is refused with the reason.
  const drawable = !locked;
  return (
    <>
      <Handle
        id={CONSULT_IN}
        type="target"
        position={Position.Top}
        isConnectable={drawable}
        className={cn(HANDLE, CATEGORY.agent.ring)}
      />
      <Handle
        id={AGENT_IN}
        type="target"
        position={Position.Left}
        isConnectable={drawable}
        className={cn(HANDLE, CATEGORY.agent.ring)}
      />
      <div
        className={cn(
          CARD,
          CATEGORY.agent.bar,
          "flex flex-col gap-4 px-12 py-10",
          cardFrame(selected),
          !data.enabled && "opacity-[.55]",
        )}
      >
        <CardHead
          icon="target"
          category="agent"
          kind={t(data.moderator ? "node.moderator" : "node.agent")}
          aside={
            <>
              {busy ? (
                <span className="animate-halo text-11 font-medium text-ink">
                  {t("node.working")}
                </span>
              ) : !data.enabled ? (
                <Status tone="rest" size={12}>
                  {t("node.disabled")}
                </Status>
              ) : data.isDefault ? (
                <span className="text-11 text-meta">{t("node.default")}</span>
              ) : null}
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
          }
        />
        <CardTitle>{data.name}</CardTitle>
        <CardDetail>
          {[data.slug, data.model].filter(Boolean).join(" · ")}
        </CardDetail>
      </div>
      <Handle
        id={AGENT_OUT}
        type="source"
        position={Position.Right}
        isConnectable={drawable}
        className={cn(HANDLE, CATEGORY.agent.ring)}
      />
      <Handle
        id={CONSULT_OUT}
        type="source"
        position={Position.Bottom}
        isConnectable={drawable}
        className={cn(HANDLE, CATEGORY.agent.ring)}
      />
    </>
  );
}

function SystemNodeView({ id, data, selected }: NodeProps<SystemNode>) {
  const t = useTranslations("agent_canvas");
  const { locked, openSettings } = useContext(CanvasViewContext);
  const isServer = data.type === "mcp_server";
  const kind = isServer
    ? t("node.mcp_server")
    : data.pluginKind && t.has(`plugin_kind.${data.pluginKind}`)
      ? t(`plugin_kind.${data.pluginKind}`)
      : t("node.plugin");
  return (
    <>
      <Handle
        id={AGENT_IN}
        type="target"
        position={Position.Left}
        isConnectable={!locked}
        className={cn(HANDLE, CATEGORY.system.ring)}
      />
      <div
        className={cn(
          CARD,
          CATEGORY.system.bar,
          "flex flex-col gap-4 px-12 py-10",
          cardFrame(selected),
          data.disabled && "opacity-[.55]",
        )}
      >
        <CardHead
          icon={isServer ? "plug" : "puzzle"}
          category="system"
          kind={kind}
          aside={
            data.missing ? (
              <Status tone="warn" size={12}>
                {t("node.package_missing")}
              </Status>
            ) : data.disabled ? (
              <Status tone="rest" size={12}>
                {t("node.disabled")}
              </Status>
            ) : (
              <>
                <span className="text-11 text-meta tabular-nums">
                  {t("node.agents", { count: data.agents })}
                </span>
                <CardAction
                  icon="dots"
                  label={t("node.settings")}
                  onClick={() => openSettings(id)}
                />
              </>
            )
          }
        />
        <CardTitle>{data.name}</CardTitle>
        <CardDetail>
          {[data.ref, data.version].filter(Boolean).join(" · ")}
        </CardDetail>
      </div>
      <Handle
        id={EXTERNAL_OUT}
        type="source"
        position={Position.Right}
        isConnectable={false}
        className={HIDDEN_HANDLE}
      />
    </>
  );
}

/** An agent's channels or systems, folded into one card with a count. */
function StackNodeView({ data }: NodeProps<StackNode>) {
  const t = useTranslations("agent_canvas");
  const { toggleFold } = useContext(CanvasViewContext);
  const category: Category = data.side === "channels" ? "channel" : "system";
  const rest = data.count - data.names.length;
  const preview = [
    ...data.names.map((name) =>
      data.side === "channels" ? channelTypeLabel(name) : name,
    ),
    ...(rest > 0 ? [t("stack.more", { count: rest })] : []),
  ].join(", ");
  return (
    <>
      {data.side === "systems" && (
        <Handle
          id={AGENT_IN}
          type="target"
          position={Position.Left}
          isConnectable={false}
          className={HIDDEN_HANDLE}
        />
      )}
      <button
        type="button"
        aria-expanded={data.open}
        className={cn(
          CARD,
          CATEGORY[category].bar,
          // The node is neither selectable nor draggable, so React Flow takes
          // the pointer from it: the switch takes it back.
          "nodrag nopan pointer-events-auto flex h-60 cursor-pointer flex-col justify-center gap-4 border px-12",
          data.open
            ? "border-dashed border-line-strong bg-transparent shadow-none"
            : "border-line-strong bg-surface after:absolute after:inset-x-8 after:-bottom-5 after:h-5 after:rounded-b-control after:border after:border-t-0 after:border-line-strong after:bg-surface after:content-[''] hover:bg-lit",
        )}
        onClick={() => toggleFold(data.side, data.agentSlug ?? UNLINKED)}
      >
        <span className="flex items-center gap-6">
          <Icon
            name={data.open ? "chevron-down" : "chevron-right"}
            size={13}
            className={CATEGORY[category].text}
          />
          <span className={cn("text-11 font-medium", CATEGORY[category].text)}>
            {t(`stack.${data.side}`, { count: data.count })}
          </span>
          <span className="flex-1" />
          <span className="text-11 text-meta">
            {t(data.open ? "stack.collapse" : "stack.expand")}
          </span>
        </span>
        <span className="overflow-hidden text-12 text-ellipsis whitespace-nowrap text-text">
          {data.open
            ? (data.agentName ?? t(`stack.unlinked_${data.side}`))
            : data.agentName === null
              ? `${t(`stack.unlinked_${data.side}`)}: ${preview}`
              : preview}
        </span>
      </button>
      {data.side === "channels" && (
        <Handle
          id={CHANNEL_HEAD}
          type="source"
          position={Position.Right}
          isConnectable={false}
          className={HIDDEN_HANDLE}
        />
      )}
    </>
  );
}

/** What a system reaches outside: read from the plugin, never maintained. */
function ExternalNodeView({ data }: NodeProps<ExternalNode>) {
  const t = useTranslations("agent_canvas");
  return (
    <>
      <Handle
        id={EXTERNAL_IN}
        type="target"
        position={Position.Left}
        isConnectable={false}
        className={HIDDEN_HANDLE}
      />
      <div
        title={t("node.external_via", { systems: data.via.join(", ") })}
        className={cn(
          CARD,
          CATEGORY.external.bar,
          // Takes the pointer back: a click here is not a click on the canvas.
          "pointer-events-auto flex flex-col gap-4 border border-dashed border-line-strong bg-surface px-12 py-10 shadow-none",
        )}
      >
        <CardHead
          icon="external"
          category="external"
          kind={t("node.external")}
          aside={<span className="text-11 text-meta">{t("node.derived")}</span>}
        />
        <CardTitle>{data.name}</CardTitle>
        {data.url ? (
          <a
            href={data.url}
            target="_blank"
            rel="noreferrer"
            className="nodrag nopan overflow-hidden font-mono text-11 text-ellipsis whitespace-nowrap text-meta underline-offset-2 hover:text-ink hover:underline"
          >
            {data.url}
          </a>
        ) : (
          <CardDetail>{data.host}</CardDetail>
        )}
      </div>
    </>
  );
}

function HeadingNodeView({ data }: NodeProps<HeadingNode>) {
  const t = useTranslations("agent_canvas");
  const to = useTranslations("agent_org");
  const { add, locked } = useContext(CanvasViewContext);
  return (
    <span className="flex w-260 items-center gap-8 text-12 text-meta">
      <span
        aria-hidden
        className={cn(
          "h-8 w-8 shrink-0 rounded-editor",
          CATEGORY[COLUMN_CATEGORY[data.column]].mark,
        )}
      />
      <span className="flex-1">
        {data.row ? to(`row.${data.row}`) : t(`column.${data.column}`)}
      </span>
      {/* The heading itself takes no pointer: only its link does. */}
      {data.column === "externals" ? (
        <span>{t("node.derived")}</span>
      ) : (
        <TextLink
          icon="plus"
          className="nodrag nopan pointer-events-auto"
          onClick={locked ? undefined : () => add(data.column)}
        >
          {t(`add.${data.column}`)}
        </TextLink>
      )}
    </span>
  );
}

export const NODE_TYPES = {
  channel: ChannelNodeView,
  agent: AgentNodeView,
  system: SystemNodeView,
  stack: StackNodeView,
  external: ExternalNodeView,
  heading: HeadingNodeView,
};
