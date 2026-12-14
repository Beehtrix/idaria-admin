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
} from "@/components/ui";
import { reachesAnybody } from "@/lib/core/agent-availability";
import { type AdminAgentDto, isModeratorAgent } from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import { useBroadReachConfirm } from "../shared/broad-reach";
import { broadAvailability } from "./canvas-availability";
import { AvailabilityRows } from "./canvas-availability-view";
import {
  addTeamMember,
  getAgentTeam,
  leadsOf,
  parseTeamErrorCode,
  removeTeamMember,
  teamRefusal,
  type TeamRelation,
} from "./canvas-team-api";

/** Who reaches the member over one of its leads: that lead's availability. */
function LeadAccess({
  lead,
  slug,
  member,
  isDefault,
}: {
  lead: AdminAgentDto | undefined;
  slug: string;
  member: string;
  isDefault: boolean;
}) {
  const t = useTranslations("agent_org");
  const names = { lead: lead?.name ?? slug, members: member };
  const availability = lead?.availability;
  return (
    <Stack gap={4}>
      <Hint>
        {isDefault
          ? t("team.access_default", names)
          : !availability
            ? t("team.access_unreported", names)
            : reachesAnybody(availability)
              ? t("team.access_body", names)
              : t("team.access_nobody", names)}
      </Hint>
      {!isDefault && availability && reachesAnybody(availability) && (
        <AvailabilityRows availability={availability} />
      )}
    </Stack>
  );
}

/**
 * Puts an agent into the team of a lead. Asked every time and written only
 * on confirmation (ADRs 0238, 0277): a team is a permission, not a drawing.
 * The dialog says what it grants before anything is saved. Either end may be
 * given; the other is picked here, so no dragging is needed.
 */
export function CanvasTeamModal({
  lead: givenLead,
  member: givenMember,
  move = false,
  manyLeads,
  agents,
  teams,
  defaultSlug,
  errorText,
  onSaved,
  onClose,
}: {
  lead?: string;
  member?: string;
  /**
   * „Change the lead“: the member leaves one of its leads for the new one.
   * Without it the new lead is added and every other lead stays.
   */
  move?: boolean;
  /** `false`: an older kernel, an agent has one lead and adding one moves it. */
  manyLeads: boolean;
  agents: readonly AdminAgentDto[];
  teams: readonly TeamRelation[];
  /** The instance's default agent; as a lead it cannot ask over the team. */
  defaultSlug: string | null;
  errorText: (cause: unknown) => string;
  /** After a write: the canvas reads everything again. */
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations("agent_org");
  const tGlobal = useTranslations("global");
  const [leadSlug, setLeadSlug] = useState(givenLead);
  const [memberSlug, setMemberSlug] = useState(givenMember);
  const [formerSlug, setFormerSlug] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const broadReach = useBroadReachConfirm(
    (slug) => agents.find((agent) => agent.slug === slug)?.name,
  );

  const bySlug = (slug: string | undefined) =>
    agents.find((agent) => agent.slug === slug);
  const lead = bySlug(leadSlug);
  const member = bySlug(memberSlug);
  const refusal = teamRefusal(lead, member, teams);
  const currentLeads = memberSlug ? leadsOf(memberSlug, teams) : [];
  // Asked for, or forced by a kernel that knows one lead per agent.
  const replaces = move || (!manyLeads && currentLeads.length > 0);
  const formerLead = replaces
    ? (currentLeads.find((slug) => slug === formerSlug) ??
      currentLeads[0] ??
      null)
    : null;
  const moves = formerLead !== null && formerLead !== leadSlug;
  const leadsAfter = leadSlug
    ? [
        ...currentLeads.filter((slug) => !moves || slug !== formerLead),
        leadSlug,
      ]
    : [];
  const defaultLead = lead !== undefined && lead.slug === defaultSlug;
  // What the assignment hands on: whoever may use the lead reaches the member.
  const broad = lead?.availability
    ? broadAvailability(lead.availability)
    : null;

  // ADR 0277: each write carries the revision the lead's team was read at.
  const leadTeam = useResource(
    () => (leadSlug ? getAgentTeam(leadSlug) : Promise.resolve(null)),
    [leadSlug],
  );
  const formerTeam = useResource(
    () =>
      moves && formerLead ? getAgentTeam(formerLead) : Promise.resolve(null),
    [moves, formerLead],
  );
  // A write waits until the team it changes is read: a revision from the
  // previously chosen lead, or none while loading, would skip the check.
  const isReadFor = (
    team: { data: { slug: string } | null | undefined; loading: boolean },
    slug: string | null | undefined,
  ) => !team.loading && team.data?.slug === slug;
  const teamsRead =
    isReadFor(leadTeam, leadSlug) &&
    (!moves || isReadFor(formerTeam, formerLead));
  const readError = leadTeam.error ?? (moves ? formerTeam.error : null);

  /** Who can stand at the open end, with the reason where one cannot. */
  const choices = (end: "lead" | "member") =>
    agents
      .filter((agent) => !isModeratorAgent(agent))
      .map((agent) => {
        const reason =
          end === "lead"
            ? teamRefusal(agent, member, teams)
            : teamRefusal(lead, agent, teams);
        return {
          value: agent.slug,
          label: agent.name,
          disabled: reason !== null,
          description: reason ? t(`team.refusal.${reason}`) : undefined,
        };
      });

  async function submit() {
    if (!lead || !member || refusal || !teamsRead) return;
    setBusy(true);
    setError(null);
    const outcome = await (async () => {
      // The new membership first. The kernel may ask to confirm what the
      // team opens to everyone; declining then leaves everything as it was.
      const joined = await broadReach.guard(member.name, (confirm) =>
        addTeamMember(
          lead.slug,
          member.slug,
          leadTeam.data?.revision,
          confirm,
        ).then(() => true),
      );
      if (!joined) return "declined" as const;
      if (moves && formerLead) {
        await removeTeamMember(
          formerLead,
          member.slug,
          formerTeam.data?.revision,
        );
      }
      return "saved" as const;
    })().catch((cause: unknown) => {
      const code = parseTeamErrorCode(cause);
      setError(code ? t(`team.error.${code}`) : errorText(cause));
      return "failed" as const;
    });
    if (outcome === "declined") {
      setBusy(false);
      return;
    }
    const failed = outcome === "failed";
    // Also after a failure: one of two writes may have gone through.
    await onSaved();
    setBusy(false);
    if (failed) {
      await Promise.all([leadTeam.reload(), formerTeam.reload()]);
      return;
    }
    onClose();
  }

  const names = { lead: lead?.name ?? "", members: member?.name ?? "" };
  return (
    <Modal
      open
      width={520}
      onClose={busy ? undefined : onClose}
      title={t(move ? "team.move_title" : "team.assign_title")}
      description={t(
        move ? "team.move_description" : "team.assign_description",
      )}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {tGlobal("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!lead || !member || refusal !== null || !teamsRead}
            loading={busy}
            onClick={() => void submit()}
          >
            {t(moves ? "team.move_submit" : "team.assign_submit")}
          </Button>
        </>
      }
    >
      {broadReach.dialog}
      <Stack gap={16}>
        <Field label={t("team.lead")}>
          <Select
            value={leadSlug}
            onChange={setLeadSlug}
            options={choices("lead")}
            placeholder={t("team.pick_lead")}
            searchable
            disabled={busy || givenLead !== undefined}
          />
        </Field>
        <Field label={t("team.member")}>
          <Select
            value={memberSlug}
            onChange={setMemberSlug}
            options={choices("member")}
            placeholder={t("team.pick_member")}
            searchable
            disabled={busy || givenMember !== undefined}
          />
        </Field>
        {move && currentLeads.length > 1 && (
          <Field label={t("team.former_lead")}>
            <Select
              value={formerLead ?? undefined}
              onChange={setFormerSlug}
              options={currentLeads.map((slug) => ({
                value: slug,
                label: bySlug(slug)?.name ?? slug,
              }))}
              disabled={busy}
            />
          </Field>
        )}
        {refusal && (
          <InlineNotice tone="info" title={t(`team.refusal.${refusal}`)} />
        )}
        {lead && member && !refusal && (
          <InlineNotice
            tone="info"
            title={t("team.meaning_title", {
              lead: lead.name,
              member: member.name,
            })}
          >
            <Stack gap={8}>
              {!defaultLead && <span>{t("team.meaning", names)}</span>}
              <span>{t("team.meaning_channels", names)}</span>
            </Stack>
          </InlineNotice>
        )}
        {lead && member && !refusal && (
          <Stack gap={8}>
            <span className="text-13 font-medium text-ink">
              {t("team.access_title", { member: member.name })}
            </span>
            <Hint>
              {t("team.leads_after", {
                member: member.name,
                count: leadsAfter.length,
                leads: leadsAfter
                  .map((slug) => bySlug(slug)?.name ?? slug)
                  .join(", "),
              })}
            </Hint>
            {leadsAfter.map((slug) => (
              <LeadAccess
                key={slug}
                lead={bySlug(slug)}
                slug={slug}
                member={member.name}
                isDefault={slug === defaultSlug}
              />
            ))}
          </Stack>
        )}
        {lead && member && !refusal && !defaultLead && broad && (
          <InlineNotice
            tone="warn"
            title={t(`team.access_broad.${broad}_title`, names)}
          >
            {t(`team.access_broad.${broad}`, names)}
          </InlineNotice>
        )}
        {lead && member && !refusal && defaultLead && (
          <InlineNotice
            tone="warn"
            title={t("team.default_lead_title", { lead: lead.name })}
          >
            {t("team.default_lead", names)}
          </InlineNotice>
        )}
        {lead && member && !refusal && moves && formerLead && (
          <Hint>
            {t("team.move_hint", {
              member: member.name,
              former: bySlug(formerLead)?.name ?? formerLead,
            })}
          </Hint>
        )}
        {error && <ErrorBlock what={error} />}
        {!error && readError != null && (
          <ErrorBlock what={errorText(readError)} />
        )}
      </Stack>
    </Modal>
  );
}
