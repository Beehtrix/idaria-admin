"use client";

import { useFormatter, useTranslations } from "next-intl";

import { Hint, KeyValueRow, Mono, Stack, TextLink } from "@/components/ui";
import {
  type AgentAvailability,
  reachesAnybody,
} from "@/lib/core/agent-availability";
import type { AdminAgentDto } from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import type { RoomLabelOf } from "../shared/room-access-lines";
import { RoomAccessSection } from "../shared/room-access-section";
import {
  availabilityStanding,
  leadReach,
  reachTotal,
} from "./canvas-availability";
import { accessOf } from "./canvas-model";
import { channelTypeLabel } from "./canvas-nodes";
import { getAgentTeam, type TeamAsking, teamAsking } from "./canvas-team-api";

/**
 * Who may use an agent and in which channels, in full: every person and role
 * by its reference, every channel by name.
 */
export function AvailabilityRows({
  availability,
}: {
  availability: AgentAvailability;
}) {
  const t = useTranslations("agent_org");
  const { everyone, principals, channels } = availability;
  return (
    <div className="flex flex-col">
      <KeyValueRow label={t("availability.who")}>
        {everyone ? (
          t("availability.everyone")
        ) : principals.length === 0 ? (
          t("availability.no_one")
        ) : (
          <span className="flex flex-col items-end gap-2">
            {principals.map((principal) => (
              <Mono key={principal} size={13}>
                {principal}
              </Mono>
            ))}
          </span>
        )}
      </KeyValueRow>
      <KeyValueRow label={t("availability.channels")}>
        {channels === null
          ? t("availability.all_channels")
          : channels.length === 0
            ? t("availability.no_channel")
            : channels.map(channelTypeLabel).join(", ")}
      </KeyValueRow>
    </div>
  );
}

/** One way to an agent, short: who, and under it the channels. */
function WayValue({ availability }: { availability: AgentAvailability }) {
  const t = useTranslations("agent_org");
  const { everyone, principals, channels } = availability;
  return (
    <span className="flex flex-col items-end gap-2">
      {everyone
        ? t("availability.everyone")
        : principals.length === 0
          ? t("availability.no_one")
          : principals.map((principal) => (
              <Mono key={principal} size={13}>
                {principal}
              </Mono>
            ))}
      <span className="text-12 text-meta">
        {channels === null
          ? t("availability.all_channels")
          : channels.length === 0
            ? t("availability.no_channel")
            : channels.map(channelTypeLabel).join(", ")}
      </span>
    </span>
  );
}

/** The kernel's reasons a lead cannot ask, as the team line words them. */
const BLOCKED: readonly TeamAsking[] = [
  "default_lead",
  "lead_not_active",
  "member_not_active",
  "blueprint",
  "not_ready",
];

/**
 * An agent's availability in the inspector, worded for the team it stands
 * in: a member nobody may use directly is reached over its lead, and whoever
 * may use a lead reaches its team as well.
 */
export function AgentAvailabilitySummary({
  agent,
  leads,
  members,
  defaultSlug,
  href,
  roomLabelOf,
}: {
  agent: AdminAgentDto;
  /** Every lead of the agent, the one it stands under first. */
  leads: readonly AdminAgentDto[];
  /** Names of the agents this one leads. */
  members: readonly string[];
  /** The instance's default agent; as a lead it cannot ask over the team. */
  defaultSlug: string | null;
  /** Where the availability is edited. */
  href: string;
  /** Names of the chats the canvas knows, for the rooms. */
  roomLabelOf: RoomLabelOf;
}) {
  const t = useTranslations("agent_org");
  const format = useFormatter();
  const leadKey = leads.map((lead) => lead.slug).join("\n");
  // The kernel says per lead whether it can ask this member at all. A lead
  // whose team cannot be read counts as not known, which is not a refusal.
  const leadTeams = useResource(
    () =>
      Promise.all(
        leads.map((lead) => getAgentTeam(lead.slug).catch(() => null)),
      ),
    [leadKey, agent.slug],
  );
  // The kernel names the agent's leads with whom each is available to; the
  // agents list says the same and stands in where the kernel does not.
  const ownTeam = useResource(
    () =>
      leadKey === ""
        ? Promise.resolve(null)
        : getAgentTeam(agent.slug).catch(() => null),
    [leadKey, agent.slug],
  );
  const availabilityOf = (lead: AdminAgentDto) =>
    ownTeam.data?.leads?.find((entry) => entry.slug === lead.slug)
      ?.availability ?? lead.availability;
  const access = accessOf(agent);
  const reaches = leads.map((lead, index) => ({
    lead,
    access: accessOf(lead),
    asking: leadTeams.loading
      ? null
      : teamAsking(
          leadTeams.data?.[index],
          agent.slug,
          lead.slug === defaultSlug,
        ),
  }));
  const standing = availabilityStanding(access, reaches);
  const open = reaches.filter((reach) => leadReach(reach) === "open");
  const asking =
    reaches.find((reach) => leadReach(reach) === "lead_cannot_ask")?.asking ??
    null;
  const listed = (
    entries: typeof reaches,
    type: "conjunction" | "disjunction",
  ) =>
    format.list(
      entries.map((entry) => entry.lead.name),
      { type },
    );
  const names = {
    name: agent.name,
    // Any one of the open leads is a way to the agent.
    lead:
      open.length > 0
        ? listed(open, "disjunction")
        : listed(reaches, "conjunction"),
  };
  const overLead = open.length > 0;
  // Every way to the agent, for the sum: itself, then each open lead.
  const ways = [
    ...(agent.availability && reachesAnybody(agent.availability)
      ? [{ via: null as string | null, availability: agent.availability }]
      : []),
    ...open.flatMap((reach) => {
      const availability = availabilityOf(reach.lead);
      return availability ? [{ via: reach.lead.name, availability }] : [];
    }),
  ];
  const total = reachTotal(ways.map((way) => way.availability));
  return (
    <Stack gap={8}>
      <span className="text-13 font-medium text-ink">
        {t("availability.title")}
      </span>
      {standing === "direct" && agent.availability
        ? !overLead && <AvailabilityRows availability={agent.availability} />
        : standing !== "unreported" && (
            <div className="flex flex-col">
              <KeyValueRow label={t("availability.who")}>
                {t(
                  standing === "via_lead"
                    ? "availability.standing_via_lead"
                    : standing === "nobody"
                      ? "availability.no_one"
                      : "availability.standing_not_direct",
                  names,
                )}
              </KeyValueRow>
            </div>
          )}
      <RoomAccessSection
        slug={agent.slug}
        agentName={agent.name}
        labelOf={roomLabelOf}
        leadsTeam={members.length > 0}
        // A line drawn or removed changes the agent's bindings.
        reloadKey={agent.bindings
          .map((binding) => `${binding.channel_type}:${binding.channel_key}`)
          .join("\n")}
      />
      {overLead && standing !== "unreported" && (
        <Stack gap={4}>
          <Hint>{t("availability.total_title", names)}</Hint>
          <div className="flex flex-col">
            <KeyValueRow label={t("availability.total")}>
              {total.everyone
                ? t("availability.everyone")
                : t("availability.total_named", {
                    count: total.principals.length,
                  })}
            </KeyValueRow>
            {ways.map((way) => (
              <KeyValueRow
                key={way.via ?? ""}
                label={
                  way.via === null
                    ? t("availability.way_direct")
                    : t("availability.way_lead", { lead: way.via })
                }
              >
                <WayValue availability={way.availability} />
              </KeyValueRow>
            ))}
          </div>
          <Hint>{t("availability.rooms_not_counted")}</Hint>
        </Stack>
      )}
      {standing === "unreported" && <Hint>{t("availability.unreported")}</Hint>}
      {standing === "via_lead" && (
        <Hint>{t("availability.via_lead_hint", names)}</Hint>
      )}
      {standing === "direct" && overLead && (
        <Hint>{t("availability.also_via_lead", names)}</Hint>
      )}
      {standing === "lead_unused" && (
        <Hint>{t("availability.lead_unused_hint", names)}</Hint>
      )}
      {standing === "lead_cannot_ask" && (
        <Hint>
          {t("availability.lead_cannot_ask_hint", {
            ...names,
            reason:
              asking !== null && BLOCKED.includes(asking)
                ? t(`team.asking_${asking}`)
                : t("team.asking_not_ready"),
          })}
        </Hint>
      )}
      {standing === "nobody" && (
        <Hint>
          {t(
            members.length > 0
              ? "availability.nobody_lead_hint"
              : "availability.nobody_hint",
            { ...names, members: members.join(", ") },
          )}
        </Hint>
      )}
      {standing === "direct" && members.length > 0 && (
        <Hint>
          {t("availability.team_hint", {
            ...names,
            members: members.join(", "),
          })}
        </Hint>
      )}
      <TextLink href={href} icon="arrow-right">
        {t("availability.edit")}
      </TextLink>
    </Stack>
  );
}
