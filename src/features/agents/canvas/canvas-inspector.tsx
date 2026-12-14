"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import {
  Button,
  ConfirmAction,
  Hint,
  KeyValueRow,
  Mono,
  Pane,
  Row,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import type { AdminAgentDto, PluginCatalogEntryDto } from "@/lib/core/agents";
import type { ConsultationGrantDto } from "@/lib/core/consultation";
import { useResource } from "@/lib/use-resource";

import { effectiveLevel } from "../detail/consultation-logic";
import { ConsultationReach } from "../detail/consultation-reach";
import { PluginDependencyStatus } from "../detail/plugin-dependency-lines";
import { AgentReachSummary } from "../shared/agent-reach";
import type { CanvasIdentity } from "./canvas-api";
import { roomLabelsOfGraph } from "./canvas-availability";
import { AgentAvailabilitySummary } from "./canvas-availability-view";
import {
  type AgentData,
  type CanvasEdgeSpec,
  type CanvasGraph,
  type CanvasNodeSpec,
  type ChannelData,
  defaultAgentSlug,
  grantState,
  holdersOf,
  isKernelCapabilityRef,
  type SystemData,
} from "./canvas-model";
import {
  type CanvasLayout,
  CATEGORY,
  type Category,
  channelTypeLabel,
} from "./canvas-nodes";
import {
  getAgentTeam,
  leadsOf,
  membersOf,
  supportsManyLeads,
  supportsTeams,
  type TeamAsking,
  teamAsking,
  type TeamRelation,
} from "./canvas-team-api";

const GRANT_STATUS_KEY = {
  enabled: "inspector.enabled",
  off: "inspector.grant_off",
  inactive: "inspector.grant_inactive",
} as const;

const GRANT_HINT_KEY = {
  enabled: "inspector.grant_hint",
  off: "inspector.grant_off_hint",
  inactive: "inspector.grant_inactive_hint",
} as const;

export type CanvasSelection =
  | { kind: "node"; node: CanvasNodeSpec }
  | { kind: "edge"; edge: CanvasEdgeSpec }
  | null;

export type InspectorActions = {
  busy: boolean;
  /** Settles when the write is done; rejects with its refusal. */
  unbind: (channelType: string, channelKey: string) => Promise<unknown>;
  setGrant: (agentSlug: string, pluginId: string, enabled: boolean) => void;
  /** Settles when the write is done; rejects with its refusal. */
  grantOff: (agentSlug: string, pluginId: string) => Promise<unknown>;
  editConsultation: (grant: ConsultationGrantDto) => void;
  revokeConsultation: (from: string, to: string) => Promise<unknown>;
  /** Open the dialogs that link without a line, with what is known. */
  bind: (prefill: { channelType?: string; agentSlug?: string }) => void;
  grant: (prefill: { agentSlug?: string; pluginId?: string }) => void;
  consult: (from: string) => void;
  /** Opens the dialog that puts an agent into a team. */
  team: (ends: { lead?: string; member?: string; move?: boolean }) => void;
  removeFromTeam: (lead: string, member: string) => Promise<unknown>;
  /** The wizard that installs, sets up and reviews a system. */
  connect: (pluginId: string) => void;
};

type Lookup = {
  graph: CanvasGraph;
  agents: readonly AdminAgentDto[];
  consultations: readonly ConsultationGrantDto[];
  teams: readonly TeamRelation[];
  identities: ReadonlyMap<string, CanvasIdentity>;
  /** The assignment catalogue: what a package depends on. */
  catalog: readonly PluginCatalogEntryDto[];
};

const agentHref = (slug: string, tab?: string) =>
  `/agents/all/${encodeURIComponent(slug)}${tab ? `?tab=${tab}` : ""}`;

function Rows({ children }: { children: ReactNode }) {
  return <div className="flex flex-col">{children}</div>;
}

const CATEGORIES: readonly (readonly [Category, string])[] = [
  ["channel", "column.channels"],
  ["agent", "column.agents"],
  ["system", "column.systems"],
];

/** The links that open a dialog for the selected card. */
function LinkActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-col items-start gap-8">{children}</div>;
}

export type CanvasActivityState = {
  count: number;
  available: boolean;
  /** `false` = the instance lists no single turns. */
  turns: boolean;
};

/** The three kinds of line of the org chart, as the legend samples them. */
const LINE_KEYS = [
  { key: "team", color: "var(--category-agent)", dash: undefined, width: 2 },
  { key: "ask", color: "var(--category-agent)", dash: "5 5", width: 1.25 },
  { key: "use", color: "var(--category-channel)", dash: "1.5 5", width: 1.5 },
] as const;

/** How lines are drawn in the org chart, where the rings sit elsewhere. */
const ORG_LEGEND = [
  "focus",
  "card",
  "team",
  "consultation",
  "peers",
  "channel",
  "binding",
  "grant",
  "permissions",
  "entries",
] as const;

function Legend({
  activity,
  layout,
}: {
  activity: CanvasActivityState;
  layout: CanvasLayout;
}) {
  const t = useTranslations("agent_canvas");
  const to = useTranslations("agent_org");
  // The org chart explains itself at a glance; the long form is one click away.
  const [full, setFull] = useState(false);
  if (layout === "org" && !full) {
    return (
      <Pane pad={16} gap={10} title={to("legend.title")}>
        <Stack gap={12}>
          <div className="flex flex-col gap-8">
            {LINE_KEYS.map(({ key, color, dash, width }) => (
              <span
                key={key}
                className="flex items-center gap-10 text-13 text-text"
              >
                <svg aria-hidden width={32} height={8} className="shrink-0">
                  <line
                    x1={1}
                    y1={4}
                    x2={31}
                    y2={4}
                    stroke={color}
                    strokeWidth={width}
                    strokeDasharray={dash}
                    strokeLinecap="round"
                  />
                </svg>
                {to(`legend.line_${key}`)}
              </span>
            ))}
          </div>
          <Hint>{to("legend.short_focus")}</Hint>
          <Hint>{to("legend.short_peers")}</Hint>
          <span className="text-13 text-text tabular-nums">
            {activity.available
              ? t("legend.activity_count", { count: activity.count })
              : t("legend.activity_unavailable")}
          </span>
          <TextLink icon="chevron-down" onClick={() => setFull(true)}>
            {to("legend.more")}
          </TextLink>
        </Stack>
      </Pane>
    );
  }
  return (
    <Pane pad={16} gap={10} title={t("legend.title")}>
      <Stack gap={10}>
        {layout === "org" && (
          <TextLink icon="chevron-right" onClick={() => setFull(false)}>
            {to("legend.less")}
          </TextLink>
        )}
        <div className="flex flex-col gap-2">
          <span className="text-13 font-medium text-ink">
            {t("legend.activity_title")}
          </span>
          <span className="text-13 text-text tabular-nums">
            {activity.available
              ? t("legend.activity_count", { count: activity.count })
              : t("legend.activity_unavailable")}
          </span>
          <Hint>{t("legend.activity_body")}</Hint>
          {activity.available && !activity.turns && (
            <Hint>{t("legend.activity_no_turns")}</Hint>
          )}
        </div>
        <div className="flex flex-col gap-6">
          <span className="text-13 font-medium text-ink">
            {t("legend.colors_title")}
          </span>
          {CATEGORIES.map(([category, key]) => (
            <span
              key={category}
              className="flex items-center gap-8 text-13 text-text"
            >
              <span
                aria-hidden
                className={`h-8 w-8 shrink-0 rounded-editor ${CATEGORY[category].mark}`}
              />
              {t(key)}
            </span>
          ))}
          <Hint>{t("legend.colors_body")}</Hint>
        </div>
        {layout === "org"
          ? ORG_LEGEND.map((key) => (
              <div key={key} className="flex flex-col gap-2">
                <span className="text-13 font-medium text-ink">
                  {to(`legend.${key}_title`)}
                </span>
                <Hint>{to(`legend.${key}_body`)}</Hint>
              </div>
            ))
          : (
              ["binding", "grant", "consultation", "derived", "stack"] as const
            ).map((key) => (
              <div key={key} className="flex flex-col gap-2">
                <span className="text-13 font-medium text-ink">
                  {t(`legend.${key}_title`)}
                </span>
                <Hint>{t(`legend.${key}_body`)}</Hint>
              </div>
            ))}
      </Stack>
    </Pane>
  );
}

function ChannelDetails({
  data,
  actions,
}: {
  data: ChannelData;
  actions: InspectorActions;
}) {
  const t = useTranslations("agent_canvas");
  const bound = data.chats.filter((row) => row.boundSlug !== null);
  return (
    <Pane
      pad={16}
      gap={12}
      title={channelTypeLabel(data.channelType)}
      description={t("node.channel")}
    >
      <Rows>
        <KeyValueRow label={t("inspector.channel_type")}>
          <Mono size={13}>{data.channelType}</Mono>
        </KeyValueRow>
        <KeyValueRow label={t("inspector.plugin")}>
          {data.pluginId ? <Mono size={13}>{data.pluginId}</Mono> : "–"}
        </KeyValueRow>
        <KeyValueRow label={t("inspector.chats")}>
          <span className="tabular-nums">{data.chats.length}</span>
        </KeyValueRow>
        <KeyValueRow label={t("inspector.bound")}>
          <span className="tabular-nums">{bound.length}</span>
        </KeyValueRow>
      </Rows>
      {data.chats.length === 0 && <Hint>{t("inspector.channel_empty")}</Hint>}
      <LinkActions>
        <TextLink
          icon="plus"
          onClick={
            actions.busy
              ? undefined
              : () => actions.bind({ channelType: data.channelType })
          }
        >
          {t("inspector.add_binding")}
        </TextLink>
        <TextLink href="/agents/channels" icon="arrow-right">
          {t("inspector.open_routing")}
        </TextLink>
      </LinkActions>
    </Pane>
  );
}

/** WUI-14 — removing a channel binding is confirmed before it is written. */
export function UnbindBinding({
  chat,
  agent,
  busy,
  onConfirm,
}: {
  chat: string;
  agent: string;
  busy: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  const t = useTranslations("agent_canvas");
  return (
    <ConfirmAction
      level={1}
      tone="warn"
      title={t("confirm.unbind_title", { chat })}
      confirmLabel={t("button.unbind")}
      onConfirm={onConfirm}
      trigger={({ start }) => (
        <Button size={32} disabled={busy} onClick={start}>
          {t("button.unbind")}
        </Button>
      )}
    >
      {t("confirm.unbind_body", { chat, agent })}
    </ConfirmAction>
  );
}

/** WUI-14 — switching a plugin grant off is confirmed before it is written. */
export function GrantOff({
  plugin,
  agent,
  busy,
  inactive = false,
  onConfirm,
}: {
  plugin: string;
  agent: string;
  busy: boolean;
  /** Stored on the instance default, so it has no effect today. */
  inactive?: boolean;
  onConfirm: () => Promise<unknown>;
}) {
  const t = useTranslations("agent_canvas");
  return (
    <ConfirmAction
      level={1}
      tone="warn"
      title={t("confirm.grant_off_title", { plugin })}
      confirmLabel={t("button.grant_off")}
      onConfirm={onConfirm}
      trigger={({ start }) => (
        <Button size={32} disabled={busy} onClick={start}>
          {t("button.grant_off")}
        </Button>
      )}
    >
      {t(
        inactive ? "confirm.grant_off_inactive_body" : "confirm.grant_off_body",
        { plugin, agent },
      )}
    </ConfirmAction>
  );
}

/** Takes a member out of a team, after one question. */
function RemoveFromTeam({
  lead,
  member,
  nameOf,
  actions,
  named = false,
}: {
  lead: string;
  member: string;
  nameOf: (slug: string) => string;
  actions: InspectorActions;
  /** Names the lead on the button: the member has several. */
  named?: boolean;
}) {
  const to = useTranslations("agent_org");
  const names = { lead: nameOf(lead), member: nameOf(member) };
  return (
    <ConfirmAction
      level={1}
      tone="warn"
      title={to("team.remove_title", names)}
      confirmLabel={to("team.remove")}
      onConfirm={() => actions.removeFromTeam(lead, member)}
      trigger={({ start }) => (
        <Button
          size={32}
          variant="ghost"
          disabled={actions.busy}
          onClick={start}
        >
          {named ? to("team.remove_from", names) : to("team.remove")}
        </Button>
      )}
    >
      {to("team.remove_body", names)}
    </ConfirmAction>
  );
}

/** The ways of asking that come with a sentence of their own. */
const ASKING_WITH_HINT: ReadonlySet<TeamAsking> = new Set<TeamAsking>([
  "grant",
  "default_lead",
  "lead_not_active",
  "member_not_active",
  "blueprint",
]);

/** One team line: who leads whom, and how the lead asks this member. */
function TeamLine({
  lead,
  member,
  lookup,
  actions,
}: {
  lead: string;
  member: string;
  lookup: Lookup;
  actions: InspectorActions;
}) {
  const to = useTranslations("agent_org");
  const nameOf = (slug: string) =>
    lookup.agents.find((agent) => agent.slug === slug)?.name ?? slug;
  const names = { lead: nameOf(lead), members: nameOf(member) };
  const grant = lookup.consultations.find(
    (entry) => entry.from === lead && entry.to === member,
  );
  // The kernel says per member whether and why the lead can ask it.
  const team = useResource(() => getAgentTeam(lead), [lead, member]);
  const asking = team.loading
    ? null
    : teamAsking(team.data, member, defaultAgentSlug(lookup.graph) === lead);
  const viaTeam = asking === "team";
  return (
    <Pane pad={16} gap={12} title={to("team.line_title")}>
      <Rows>
        <KeyValueRow label={to("team.lead")}>{names.lead}</KeyValueRow>
        <KeyValueRow label={to("team.member")}>{names.members}</KeyValueRow>
        <KeyValueRow label={to("team.asking")}>
          {asking === null ? "–" : to(`team.asking_${asking}`)}
        </KeyValueRow>
      </Rows>
      {asking !== null && ASKING_WITH_HINT.has(asking) && (
        <Hint>{to(`team.line_${asking}`, names)}</Hint>
      )}
      {asking === "unknown" && team.error !== undefined && (
        <Hint>{to("team.asking_unavailable")}</Hint>
      )}
      {viaTeam && <Hint>{to("team.meaning", names)}</Hint>}
      <Hint>{to("team.meaning_channels", names)}</Hint>
      {grant && asking !== "grant" && <Hint>{to("team.own_grant_hint")}</Hint>}
      <Row>
        {grant && (
          <Button
            size={32}
            disabled={actions.busy}
            onClick={() => actions.editConsultation(grant)}
          >
            {to("team.own_grant_edit")}
          </Button>
        )}
        <RemoveFromTeam
          lead={lead}
          member={member}
          nameOf={nameOf}
          actions={actions}
        />
      </Row>
    </Pane>
  );
}

/** Where an agent stands in the teams, and the ways to change that. */
function AgentTeam({
  slug,
  lookup,
  actions,
}: {
  slug: string;
  lookup: Lookup;
  actions: InspectorActions;
}) {
  const to = useTranslations("agent_org");
  if (!supportsTeams(lookup.agents)) {
    return (
      <Stack gap={8}>
        <span className="text-13 font-medium text-ink">{to("team.title")}</span>
        <Hint>{to("team.unsupported")}</Hint>
      </Stack>
    );
  }
  return <AgentTeamKnown slug={slug} lookup={lookup} actions={actions} />;
}

function AgentTeamKnown({
  slug,
  lookup,
  actions,
}: {
  slug: string;
  lookup: Lookup;
  actions: InspectorActions;
}) {
  const to = useTranslations("agent_org");
  const nameOf = (other: string) =>
    lookup.agents.find((agent) => agent.slug === other)?.name ?? other;
  const leads = leadsOf(slug, lookup.teams);
  const members = membersOf(slug, lookup.teams);
  // An older kernel knows one lead per agent: a second cannot be added.
  const canAddLead = leads.length === 0 || supportsManyLeads(lookup.agents);
  const link = (open: () => void) => (actions.busy ? undefined : open);
  const memberKey = members.join("\n");
  const team = useResource(
    () => (memberKey === "" ? Promise.resolve(null) : getAgentTeam(slug)),
    [slug, memberKey],
  );
  const leadIsDefault = defaultAgentSlug(lookup.graph) === slug;
  const askings = team.loading
    ? []
    : members.map((member) => ({
        member,
        asking: teamAsking(team.data, member, leadIsDefault),
      }));
  const isUniform = (...states: TeamAsking[]) =>
    askings.length > 0 &&
    askings.every(({ asking }) => states.includes(asking));
  return (
    <Stack gap={8}>
      <span className="text-13 font-medium text-ink">{to("team.title")}</span>
      <Rows>
        <KeyValueRow label={to("team.leads", { count: leads.length })}>
          {leads.length > 0 ? leads.map(nameOf).join(", ") : "–"}
        </KeyValueRow>
        <KeyValueRow label={to("team.members")}>
          {members.length > 0 ? members.map(nameOf).join(", ") : "–"}
        </KeyValueRow>
      </Rows>
      {isUniform("team", "unknown") && <Hint>{to("team.asks_members")}</Hint>}
      {isUniform("default_lead") && <Hint>{to("team.default_lead_hint")}</Hint>}
      {askings.length > 0 &&
        !isUniform("team", "unknown") &&
        !isUniform("default_lead") && (
          <Stack gap={4}>
            <Hint>{to("team.asking_members")}</Hint>
            <Rows>
              {askings.map(({ member, asking }) => (
                <KeyValueRow key={member} label={nameOf(member)}>
                  {to(`team.asking_${asking}`)}
                </KeyValueRow>
              ))}
            </Rows>
          </Stack>
        )}
      <LinkActions>
        {canAddLead && (
          <TextLink
            icon="plus"
            onClick={link(() => actions.team({ member: slug }))}
          >
            {to(leads.length > 0 ? "team.add_lead" : "team.choose_lead")}
          </TextLink>
        )}
        {leads.length > 0 && (
          <TextLink
            icon="plus"
            onClick={link(() => actions.team({ member: slug, move: true }))}
          >
            {to("team.change_lead")}
          </TextLink>
        )}
        <TextLink
          icon="plus"
          onClick={link(() => actions.team({ lead: slug }))}
        >
          {to("team.add_member")}
        </TextLink>
      </LinkActions>
      {leads.map((lead) => (
        <Row key={lead}>
          <RemoveFromTeam
            lead={lead}
            member={slug}
            nameOf={nameOf}
            actions={actions}
            named={leads.length > 1}
          />
        </Row>
      ))}
    </Stack>
  );
}

function AgentDetails({
  data,
  agent,
  lookup,
  actions,
}: {
  data: AgentData;
  agent: AdminAgentDto | undefined;
  lookup: Lookup;
  actions: InspectorActions;
}) {
  const link = (open: () => void) => (actions.busy ? undefined : open);
  const t = useTranslations("agent_canvas");
  // What the card no longer says: what the agent is there for.
  const role =
    lookup.identities.get(data.slug)?.shortDescription ?? data.description;
  return (
    <Pane
      pad={16}
      gap={12}
      title={data.name}
      description={t(data.moderator ? "node.moderator" : "node.agent")}
    >
      <Rows>
        <KeyValueRow label={t("inspector.slug")}>
          <Mono size={13}>{data.slug}</Mono>
        </KeyValueRow>
        <KeyValueRow label={t("inspector.status")}>
          <Status tone={data.enabled ? "ok" : "rest"}>
            {t(data.enabled ? "inspector.enabled" : "node.disabled")}
          </Status>
        </KeyValueRow>
        <KeyValueRow label={t("inspector.model")}>
          {data.model ? <Mono size={13}>{data.model}</Mono> : "–"}
        </KeyValueRow>
        <KeyValueRow label={t("inspector.bindings")}>
          <span className="tabular-nums">{agent?.bindings.length ?? 0}</span>
        </KeyValueRow>
      </Rows>
      {role && <span className="text-13 leading-20 text-text">{role}</span>}
      {data.isDefault && <Hint>{t("inspector.default_hint")}</Hint>}
      {data.moderator && <Hint>{t("inspector.moderator_hint")}</Hint>}
      <AgentReachSummary reach={agent?.reach} />
      {agent && !data.moderator && (
        <AgentAvailabilitySummary
          agent={agent}
          leads={leadsOf(data.slug, lookup.teams).flatMap(
            (slug) => lookup.agents.find((other) => other.slug === slug) ?? [],
          )}
          members={membersOf(data.slug, lookup.teams).map(
            (slug) =>
              lookup.agents.find((other) => other.slug === slug)?.name ?? slug,
          )}
          defaultSlug={defaultAgentSlug(lookup.graph)}
          href={agentHref(data.slug, "availability")}
          roomLabelOf={roomLabelsOfGraph(lookup.graph)}
        />
      )}
      {!data.moderator && (
        <AgentTeam slug={data.slug} lookup={lookup} actions={actions} />
      )}
      <LinkActions>
        {!data.moderator && (
          <>
            <TextLink
              icon="plus"
              onClick={link(() => actions.bind({ agentSlug: data.slug }))}
            >
              {t("inspector.add_binding")}
            </TextLink>
            <TextLink
              icon="plus"
              onClick={link(() => actions.grant({ agentSlug: data.slug }))}
            >
              {t("inspector.add_grant")}
            </TextLink>
            {data.enabled && (
              <TextLink
                icon="plus"
                onClick={link(() => actions.consult(data.slug))}
              >
                {t("inspector.add_consultation")}
              </TextLink>
            )}
          </>
        )}
        <TextLink href={agentHref(data.slug)} icon="arrow-right">
          {t("inspector.open_agent")}
        </TextLink>
      </LinkActions>
    </Pane>
  );
}

function SystemDetails({
  data,
  holders,
  catalog,
  actions,
}: {
  data: SystemData;
  holders: string[];
  catalog: readonly PluginCatalogEntryDto[];
  actions: InspectorActions;
}) {
  const t = useTranslations("agent_canvas");
  const isServer = data.type === "mcp_server";
  return (
    <Pane
      pad={16}
      gap={12}
      title={data.name}
      description={t(isServer ? "node.mcp_server" : "node.plugin")}
      tone={data.missing ? "warn" : undefined}
    >
      <Rows>
        <KeyValueRow label={t("inspector.id")}>
          <Mono size={13}>{data.ref}</Mono>
        </KeyValueRow>
        {data.version && (
          <KeyValueRow label={t("inspector.version")}>
            <Mono size={13}>{data.version}</Mono>
          </KeyValueRow>
        )}
        <KeyValueRow label={t("inspector.agents")}>
          {holders.length > 0 ? holders.join(", ") : "–"}
        </KeyValueRow>
      </Rows>
      {data.hosts.length > 0 && (
        <Stack gap={4}>
          <Hint>{t("inspector.hosts")}</Hint>
          {data.hosts.map((host) => (
            <Mono key={host} size={12} color="text">
              {host}
            </Mono>
          ))}
        </Stack>
      )}
      {!isServer && !data.missing && (
        // What the package works through, and whether that is connected.
        <PluginDependencyStatus
          pluginId={data.ref}
          catalog={catalog}
          onConnect={actions.connect}
        />
      )}
      {data.missing && <Hint>{t("inspector.package_missing")}</Hint>}
      {isServer && <Hint>{t("inspector.mcp_hint")}</Hint>}
      <LinkActions>
        {!isServer && !data.missing && (
          <TextLink
            icon="plus"
            onClick={
              actions.busy
                ? undefined
                : () => actions.grant({ pluginId: data.ref })
            }
          >
            {t("inspector.add_holder")}
          </TextLink>
        )}
        {!isServer && (
          <TextLink icon="key" onClick={() => actions.connect(data.ref)}>
            {t("inspector.connect_system")}
          </TextLink>
        )}
        <TextLink
          href={
            isServer
              ? `/capabilities/mcp?server=${encodeURIComponent(data.ref)}`
              : `/capabilities/plugins/${encodeURIComponent(data.ref)}`
          }
          icon="arrow-right"
        >
          {t(isServer ? "inspector.open_mcp" : "inspector.open_plugin")}
        </TextLink>
      </LinkActions>
    </Pane>
  );
}

function accessText(
  t: ReturnType<typeof useTranslations>,
  read: boolean | undefined,
  write: boolean | undefined,
): string {
  if (read === undefined && write === undefined) return "–";
  if (read && write) return t("inspector.access_read_write");
  if (write) return t("inspector.access_write");
  return read ? t("inspector.access_read") : t("inspector.access_none");
}

function EdgeDetails({
  edge,
  lookup,
  actions,
}: {
  edge: CanvasEdgeSpec;
  lookup: Lookup;
  actions: InspectorActions;
}) {
  const t = useTranslations("agent_canvas");
  const td = useTranslations("agent_detail");
  const { data } = edge;
  const nameOf = (slug: string) =>
    lookup.agents.find((agent) => agent.slug === slug)?.name ?? slug;
  const agentName = nameOf(data.agentSlug);
  const agentRow = (
    <KeyValueRow label={t("node.agent")}>{agentName}</KeyValueRow>
  );

  if (data.kind === "team") {
    return (
      <TeamLine
        lead={data.agentSlug}
        member={data.toSlug ?? ""}
        lookup={lookup}
        actions={actions}
      />
    );
  }

  if (data.kind === "binding") {
    const channelType = data.channelType ?? "";
    const channelKey = data.channelKey ?? "";
    const channel = lookup.graph.nodes.find(
      (node) => node.id === edge.source && node.type === "channel",
    );
    const row =
      channel?.type === "channel"
        ? channel.data.chats.find((c) => c.key === channelKey)
        : undefined;
    return (
      <Pane pad={16} gap={12} title={t("inspector.binding_title")}>
        <Rows>
          <KeyValueRow label={t("node.channel")}>
            {channelTypeLabel(channelType)}
          </KeyValueRow>
          <KeyValueRow label={t("inspector.chat")}>
            {row?.label ?? channelKey}
          </KeyValueRow>
          {agentRow}
        </Rows>
        <Mono size={12} color="meta">
          {channelKey}
        </Mono>
        <Hint>{t("inspector.binding_hint")}</Hint>
        <Row>
          <UnbindBinding
            chat={row?.label ?? channelKey}
            agent={agentName}
            busy={actions.busy}
            onConfirm={() => actions.unbind(channelType, channelKey)}
          />
        </Row>
      </Pane>
    );
  }

  if (data.kind === "routing") {
    return (
      <Pane pad={16} gap={12} title={t("inspector.routing_title")}>
        <Rows>
          <KeyValueRow label={t("node.channel")}>
            {channelTypeLabel(data.channelType ?? "")}
          </KeyValueRow>
          {agentRow}
        </Rows>
        {data.ownBot && <Hint>{t("inspector.own_bot_hint")}</Hint>}
        {data.isDefault && <Hint>{t("inspector.default_hint")}</Hint>}
        <TextLink href="/agents/all" icon="arrow-right">
          {t("inspector.open_agents")}
        </TextLink>
      </Pane>
    );
  }

  if (data.kind === "grant") {
    const pluginId = data.systemRef ?? "";
    const enabled = data.enabled !== false;
    // #2423, ADR-0366 — stored on the instance default, not in effect.
    const state = grantState(data);
    const kernel = isKernelCapabilityRef(pluginId);
    return (
      <Pane pad={16} gap={12} title={t("inspector.grant_title")}>
        <Rows>
          {agentRow}
          <KeyValueRow label={t("node.plugin")}>
            <Mono size={13}>{pluginId}</Mono>
          </KeyValueRow>
          <KeyValueRow label={t("inspector.status")}>
            <Status
              tone={
                state.status === "enabled"
                  ? "ok"
                  : state.status === "inactive"
                    ? "warn"
                    : "rest"
              }
            >
              {t(GRANT_STATUS_KEY[state.status])}
            </Status>
          </KeyValueRow>
          {state.showAccess && (
            <KeyValueRow label={t("inspector.access")}>
              {kernel
                ? t("inspector.kernel_capability_access")
                : accessText(t, data.read, data.write)}
            </KeyValueRow>
          )}
        </Rows>
        <Hint>{t(GRANT_HINT_KEY[state.status])}</Hint>
        <Row>
          {enabled ? (
            <GrantOff
              plugin={pluginId}
              agent={agentName}
              busy={actions.busy}
              inactive={state.status === "inactive"}
              onConfirm={() => actions.grantOff(data.agentSlug, pluginId)}
            />
          ) : (
            <Button
              size={32}
              disabled={actions.busy}
              onClick={() => actions.setGrant(data.agentSlug, pluginId, true)}
            >
              {t("button.grant_on")}
            </Button>
          )}
        </Row>
        <TextLink
          href={agentHref(data.agentSlug, "plugins")}
          icon="arrow-right"
        >
          {t("inspector.open_agent_plugins")}
        </TextLink>
      </Pane>
    );
  }

  if (data.kind === "mcp") {
    const via = data.via ?? [];
    return (
      <Pane pad={16} gap={12} title={t("inspector.mcp_title")}>
        <Rows>
          {agentRow}
          <KeyValueRow label={t("inspector.access")}>
            {accessText(t, data.read, data.write)}
          </KeyValueRow>
          <KeyValueRow label={t("inspector.via")}>
            {via.length > 0 ? (
              <Mono size={13}>{via.join(", ")}</Mono>
            ) : (
              t("inspector.via_grant")
            )}
          </KeyValueRow>
        </Rows>
        <Hint>{t("inspector.mcp_hint")}</Hint>
        <TextLink href={agentHref(data.agentSlug, "tools")} icon="arrow-right">
          {t("inspector.open_agent_tools")}
        </TextLink>
      </Pane>
    );
  }

  const toSlug = data.toSlug ?? "";
  const grant = lookup.consultations.find(
    (entry) => entry.from === data.agentSlug && entry.to === toSlug,
  );
  return (
    <Pane pad={16} gap={12} title={t("inspector.consultation_title")}>
      <Rows>
        <KeyValueRow label={t("inspector.asks")}>
          {nameOf(data.agentSlug)}
        </KeyValueRow>
        <KeyValueRow label={t("inspector.asked")}>{nameOf(toSlug)}</KeyValueRow>
      </Rows>
      {grant && (
        <Hint>
          {td("consultation.summary", {
            capabilities: grant.allowedCapabilities.length,
            memory: td(`consultation.memory.${grant.memoryAccess}`),
            context: td(
              `consultation.level.${effectiveLevel(grant.disclosure, "context")}`,
            ),
            perTurn: grant.maxCallsPerTurn,
            perDay: grant.maxCallsPerDay,
          })}
        </Hint>
      )}
      <Hint>{t("inspector.consultation_hint")}</Hint>
      <ConsultationReach name={nameOf(toSlug)} ownChannels={data.ownChannels} />
      {grant && (
        <Row gap={8}>
          <Button
            size={32}
            disabled={actions.busy}
            onClick={() => actions.editConsultation(grant)}
          >
            {td("consultation.edit")}
          </Button>
          <ConfirmAction
            level={1}
            tone="warn"
            title={td("consultation.revoke_title", { agent: nameOf(toSlug) })}
            confirmLabel={td("consultation.revoke")}
            onConfirm={() => actions.revokeConsultation(data.agentSlug, toSlug)}
            trigger={({ start }) => (
              <Button
                size={32}
                variant="ghost"
                disabled={actions.busy}
                onClick={start}
              >
                {td("consultation.revoke")}
              </Button>
            )}
          >
            {td("consultation.revoke_body", { agent: nameOf(toSlug) })}
          </ConfirmAction>
        </Row>
      )}
      <TextLink href={agentHref(data.agentSlug, "peers")} icon="arrow-right">
        {t("inspector.open_agent_peers")}
      </TextLink>
    </Pane>
  );
}

/** What the selected card or line is, and what can be done with it. */
export function CanvasInspector({
  selection,
  lookup,
  actions,
  activity,
  layout = "columns",
}: {
  activity: CanvasActivityState;
  layout?: CanvasLayout;
  selection: CanvasSelection;
  lookup: Lookup;
  actions: InspectorActions;
}) {
  if (selection === null) {
    return <Legend activity={activity} layout={layout} />;
  }
  if (selection.kind === "edge") {
    return (
      <EdgeDetails edge={selection.edge} lookup={lookup} actions={actions} />
    );
  }
  const { node } = selection;
  if (node.type === "channel") {
    return <ChannelDetails data={node.data} actions={actions} />;
  }
  if (node.type === "agent") {
    return (
      <AgentDetails
        data={node.data}
        agent={lookup.agents.find((agent) => agent.slug === node.data.slug)}
        lookup={lookup}
        actions={actions}
      />
    );
  }
  const { ref, type } = node.data;
  const holders = holdersOf(lookup.agents, ref, type).map(
    (agent) => agent.name,
  );
  return (
    <SystemDetails
      data={node.data}
      holders={holders}
      catalog={lookup.catalog}
      actions={actions}
    />
  );
}
