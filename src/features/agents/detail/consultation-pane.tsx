"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import {
  Button,
  ConfirmAction,
  ErrorBlock,
  Hint,
  Mono,
  Pane,
  Row,
  Skeleton,
  Switch,
  Table,
  TableScroll,
  Td,
  Th,
} from "@/components/ui";
import { listAdminAgents } from "@/lib/core/agents";
import { serverErrorMessage } from "@/lib/core/api-error-message";
import {
  type ConsultationGrantDto,
  type ConsultationGrantInput,
  deleteConsultationGrant,
  getAgentConsultation,
  parseConsultationErrorCode,
  putConsultationGrant,
  setConsultationSwitches,
} from "@/lib/core/consultation";
import { useResource } from "@/lib/use-resource";

import {
  type AgentTeamDto,
  getAgentTeam,
  supportsTeams,
  type TeamAsking,
} from "../canvas/canvas-team-api";
import { ConsultationGrantForm } from "./consultation-grant-form";
import {
  DEFAULT_CALLS_PER_DAY,
  DEFAULT_CALLS_PER_TURN,
  effectiveLevel,
  grantRowTeamAsking,
  grantTargets,
  type TeamConsult,
  teamConsultedBy,
  teamConsults,
  teamLeads,
  teamPermitsAny,
  teamView,
} from "./consultation-logic";

type FormState =
  | { kind: "closed" }
  | { kind: "new" }
  | { kind: "edit"; grant: ConsultationGrantDto };

const SWITCHES = ["mayConsult", "consultable"] as const;

function useConsultationErrorText() {
  const t = useTranslations("agent_detail");
  return useCallback(
    (error: unknown): string => {
      const code = parseConsultationErrorCode(error);
      if (code !== null) return t(`consultation.error.${code}`);
      return t("consultation.error.unknown", {
        detail:
          serverErrorMessage(error) ??
          (error instanceof Error ? error.message : String(error)),
      });
    },
    [t],
  );
}

/** The kernel wrote this grant with the team and nobody edited it since. */
const viaTeam = (grant: ConsultationGrantDto): boolean =>
  (grant as { viaTeam?: unknown }).viaTeam === true;

/** The agent's own team and the team of each of its leads. */
async function loadTeams(slug: string): Promise<{
  own: AgentTeamDto;
  leads: Array<{ slug: string; name: string; team: AgentTeamDto | null }>;
}> {
  const own = await getAgentTeam(slug);
  const leads = await Promise.all(
    teamLeads(own).map((lead) =>
      getAgentTeam(lead.slug)
        .then((team) => ({ ...lead, team }))
        .catch(() => ({ ...lead, team: null })),
    ),
  );
  return { own, leads };
}

/** One colleague the team alone connects this agent with. */
function TeamConsultLine({ row }: { row: TeamConsult }) {
  const t = useTranslations("agent_detail");
  const to = useTranslations("agent_org");
  return (
    <div className="flex flex-col gap-2 text-13">
      <span>{to(`team.asking_${row.asking}`)}</span>
      {row.asking === "team" && (
        <Hint>
          {t("consultation.team_terms", {
            memory: t("consultation.memory.none"),
            perTurn: DEFAULT_CALLS_PER_TURN,
            perDay: DEFAULT_CALLS_PER_DAY,
          })}
        </Hint>
      )}
    </div>
  );
}

/**
 * What the team says about the member of a grant row. A grant the team wrote
 * says where it comes from; a refusal by the team shows on either kind.
 */
function GrantRowTeamHint({
  asking,
  written,
}: {
  asking: TeamAsking | null;
  written: boolean;
}) {
  const t = useTranslations("agent_detail");
  const to = useTranslations("agent_org");
  return (
    <>
      {written && <Hint>{t("consultation.team_grant")}</Hint>}
      {asking === "team"
        ? !written && <Hint>{t("consultation.team_own_grant")}</Hint>
        : asking !== null && (
            <Hint>
              {t("consultation.team_member_verdict", {
                verdict: to(`team.asking_${asking}`),
              })}
            </Hint>
          )}
    </>
  );
}

/**
 * Spec 2042 §5.4 (#2047) — may this agent ask a colleague, and may it be
 * asked. Two switches plus directed grants; all default to off. Inside a
 * team the assignment is the permission, so members and leads are listed
 * without a switch or a grant.
 */
export function ConsultationPane({ slug }: { slug: string }) {
  const t = useTranslations("agent_detail");
  const errorText = useConsultationErrorText();
  const consultation = useResource(() => getAgentConsultation(slug), [slug]);
  const agents = useResource(() => listAdminAgents(), []);
  // A kernel that predates teams has no team routes; nothing is asked there.
  // Only a list that arrived can say so.
  const hasTeams = supportsTeams(agents.data?.agents ?? []);
  const teams = useResource(
    () => (hasTeams ? loadTeams(slug) : Promise.resolve(null)),
    [slug, hasTeams],
  );
  const [form, setForm] = useState<FormState>({ kind: "closed" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  if (consultation.error !== undefined && !consultation.data) {
    return (
      <ErrorBlock
        title={t("consultation.title")}
        what={errorText(consultation.error)}
        error={consultation.error}
        onRetry={() => void consultation.reload()}
      />
    );
  }
  if (!consultation.data) return <Skeleton height={260} />;
  const state = consultation.data;
  const list = agents.data?.agents ?? [];
  const self = list.find((agent) => agent.slug === slug);
  const nameOf = (other: string) =>
    list.find((agent) => agent.slug === other)?.name ?? other;
  // A kernel that sends no reason leaves the default agent as lead to us.
  const defaultId = agents.data?.default_agent_id ?? null;
  const isDefault = (other: string) =>
    defaultId !== null &&
    list.find((agent) => agent.slug === other)?.id === defaultId;
  const own = teams.data?.own;
  const leadTeams = (teams.data?.leads ?? []).map(({ team, ...lead }) => ({
    lead: { ...lead, isDefault: isDefault(lead.slug) },
    team,
  }));
  const teamMembers = teamConsults(own, state.consults, isDefault(slug));
  const teamLeadRows = teamConsultedBy(slug, leadTeams, state.consultedBy);
  const teamPermits = teamPermitsAny(slug, own, isDefault(slug), leadTeams);
  const view = teamView({
    agents: agents.data?.agents,
    agentsFailed: agents.error !== undefined,
    teamsLoaded: teams.data != null,
    teamsLoading: teams.loading,
    teamsFailed: teams.error !== undefined,
  });

  // A grant changes the team's verdict for its pair, so both are read again.
  const refresh = () => Promise.all([consultation.reload(), teams.reload()]);

  async function run(op: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    await op()
      .then(() => consultation.reload())
      .catch((cause: unknown) => setError(errorText(cause)));
    setBusy(false);
  }

  async function saveGrant(to: string, input: ConsultationGrantInput) {
    setFormError(null);
    await putConsultationGrant(slug, to, input)
      .then(async () => {
        setForm({ kind: "closed" });
        await refresh();
      })
      .catch((cause: unknown) => setFormError(errorText(cause)));
  }

  const summary = (grant: ConsultationGrantDto) =>
    t("consultation.summary", {
      capabilities: grant.allowedCapabilities.length,
      memory: t(`consultation.memory.${grant.memoryAccess}`),
      context: t(
        `consultation.level.${effectiveLevel(grant.disclosure, "context")}`,
      ),
      perTurn: grant.maxCallsPerTurn,
      perDay: grant.maxCallsPerDay,
    });

  return (
    <Pane
      flush
      title={t("consultation.title")}
      description={t("consultation.hint")}
      actions={
        <Button
          size={32}
          icon="plus"
          disabled={busy || !self}
          onClick={() => {
            setFormError(null);
            setForm({ kind: "new" });
          }}
        >
          {t("consultation.add")}
        </Button>
      }
    >
      <div className="flex flex-col gap-12 px-18 pt-4 pb-14">
        {SWITCHES.map((key) => (
          <Switch
            key={key}
            checked={state[key]}
            disabled={busy}
            label={t(`consultation.switch.${key}`)}
            description={t(`consultation.switch_hint.${key}`)}
            onChange={(next) =>
              void run(() => setConsultationSwitches(slug, { [key]: next }))
            }
          />
        ))}
        {teamPermits && <Hint>{t("consultation.team_note")}</Hint>}
        {view === "unavailable" && (
          <Hint>{t("consultation.team_unavailable")}</Hint>
        )}
        {error && <ErrorBlock what={error} />}
      </div>
      {state.consults.length === 0 && teamMembers.length === 0 ? (
        view !== "unavailable" && (
          <div className="border-t border-line px-18 py-14">
            {view === "loading" ? (
              <Skeleton height={14} width="50%" />
            ) : (
              <Hint>{t("consultation.consults_empty")}</Hint>
            )}
          </div>
        )
      ) : (
        <TableScroll>
          <Table rowHeight={52}>
            <thead>
              <tr>
                <Th>{t("consultation.table_agent")}</Th>
                <Th>{t("consultation.table_grant")}</Th>
                <Th className="w-200" />
              </tr>
            </thead>
            <tbody>
              {teamMembers.map((row) => (
                <tr key={`team:${row.slug}`}>
                  <Td strong>
                    <div className="flex flex-col gap-2">
                      <span className="text-14 font-medium text-ink">
                        {row.name}
                      </span>
                      <Mono size={12} color="meta">
                        {row.slug}
                      </Mono>
                    </div>
                  </Td>
                  <Td>
                    <TeamConsultLine row={row} />
                  </Td>
                  <Td />
                </tr>
              ))}
              {state.consults.map((grant) => (
                <tr key={grant.to}>
                  <Td strong>
                    <div className="flex flex-col gap-2">
                      <span className="text-14 font-medium text-ink">
                        {nameOf(grant.to)}
                      </span>
                      <Mono size={12} color="meta">
                        {grant.to}
                      </Mono>
                    </div>
                  </Td>
                  <Td>
                    <div className="flex flex-col gap-2 text-13">
                      <span>{summary(grant)}</span>
                      <GrantRowTeamHint
                        written={viaTeam(grant)}
                        asking={grantRowTeamAsking(
                          own,
                          grant.to,
                          isDefault(slug),
                        )}
                      />
                      {grant.allowedCapabilities.length > 0 && (
                        <Mono size={11} color="meta">
                          {grant.allowedCapabilities.join(", ")}
                        </Mono>
                      )}
                    </div>
                  </Td>
                  <Td align="right">
                    <Row gap={8} className="justify-end">
                      <Button
                        size={32}
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          setFormError(null);
                          setForm({ kind: "edit", grant });
                        }}
                      >
                        {t("consultation.edit")}
                      </Button>
                      <ConfirmAction
                        level={1}
                        tone="warn"
                        title={t("consultation.revoke_title", {
                          agent: nameOf(grant.to),
                        })}
                        confirmLabel={t("consultation.revoke")}
                        onConfirm={() =>
                          deleteConsultationGrant(slug, grant.to).then(refresh)
                        }
                        trigger={({ start }) => (
                          <Button
                            size={32}
                            variant="ghost"
                            disabled={busy}
                            onClick={start}
                          >
                            {t("consultation.revoke")}
                          </Button>
                        )}
                      >
                        {t("consultation.revoke_body")}
                      </ConfirmAction>
                    </Row>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableScroll>
      )}
      <div className="flex flex-col gap-8 border-t border-line px-18 py-14">
        <span className="text-13 font-medium text-meta">
          {t("consultation.consulted_by")}
        </span>
        {teamLeadRows.map((row) => (
          <div key={`team:${row.slug}`} className="flex flex-col gap-2 text-13">
            <span className="text-ink">
              {row.name}{" "}
              <Mono size={12} color="meta">
                {row.slug}
              </Mono>
            </span>
            <TeamConsultLine row={row} />
          </div>
        ))}
        {state.consultedBy.length === 0
          ? teamLeadRows.length === 0 &&
            (view === "loading" ? (
              <Skeleton height={14} width="50%" />
            ) : (
              view !== "unavailable" && (
                <Hint>{t("consultation.consulted_by_empty")}</Hint>
              )
            ))
          : state.consultedBy.map((grant) => (
              <div key={grant.from} className="flex flex-col gap-2 text-13">
                <span className="text-ink">
                  {nameOf(grant.from)}{" "}
                  <Mono size={12} color="meta">
                    {grant.from}
                  </Mono>
                </span>
                <Hint>{summary(grant)}</Hint>
                {viaTeam(grant) && <Hint>{t("consultation.team_grant")}</Hint>}
              </div>
            ))}
      </div>
      {form.kind !== "closed" && self && (
        <ConsultationGrantForm
          key={form.kind === "edit" ? form.grant.to : "new"}
          self={self}
          targets={
            form.kind === "edit"
              ? list.filter((agent) => agent.slug === form.grant.to)
              : grantTargets(list, slug, state.consults)
          }
          editing={form.kind === "edit" ? form.grant : null}
          error={formError}
          onSubmit={saveGrant}
          onClose={() => setForm({ kind: "closed" })}
        />
      )}
    </Pane>
  );
}
