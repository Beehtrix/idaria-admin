"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  AgentDot,
  Button,
  Checkbox,
  ErrorBlock,
  Field,
  Hint,
  IconButton,
  InlineNotice,
  Pane,
  ResultReceipt,
  Row,
  Select,
  Stack,
  Status,
  TextArea,
  VerticalSteps,
} from "@/components/ui";
import {
  type AgentAvailability,
  reachesAnybody,
} from "@/lib/core/agent-availability";

import { broadAvailability } from "../canvas/canvas-availability";
import { AvailabilityRows } from "../canvas/canvas-availability-view";
import {
  type ConnectStage,
  connectStageOfState,
} from "../connect-system/connect-system-logic";
import type { WorkforcePlanState } from "./use-workforce-plan";
import { WorkforceAgentCard } from "./workforce-agent-card";
import {
  WORKFORCE_DISCLOSURES,
  type WorkforcePlan,
  type WorkforceProposal,
  type WorkforceStep,
} from "./workforce-plan-api";
import {
  countRuns,
  hasBlockingIssue,
  membersWithSeveralLeads,
  plannedLeadAvailability,
  type PlanSystem,
  planSystems,
  proposalText,
  type StepRun,
  updateAgent,
  withConfirmedChange,
  withDisclosure,
  withoutAgent,
  withoutCapability,
  withoutConsultation,
} from "./workforce-plan-logic";
import { planAgentStanding } from "./workforce-plan-overlay";
import { MAX_WORKFORCE_PROMPT_CHARS } from "./workforce-prompt-modal";

export type WorkforceNames = {
  agent: (slug: string) => string;
  capability: (id: string) => string;
  /**
   * Who may use an agent of the instance today; `null` when the instance
   * does not say, `undefined` for an agent it does not have yet.
   */
  availability: (slug: string) => AgentAvailability | null | undefined;
  /** The team memberships the instance stores today. */
  teams: readonly { lead: string; member: string }[];
};

/**
 * Who reaches the members over the lead once the plan is applied, in the
 * words and with the rules of the team dialog on the canvas.
 */
function TeamAccess({
  plan,
  lead,
  members,
  names,
}: {
  plan: WorkforcePlan;
  lead: string;
  members: readonly string[];
  names: WorkforceNames;
}) {
  const t = useTranslations("agent_org");
  const availability = plannedLeadAvailability(
    plan,
    lead,
    names.availability(lead),
  );
  if (availability === null) return null;
  const words = {
    lead: names.agent(lead),
    members: members.map(names.agent).join(", "),
  };
  const broad = broadAvailability(availability);
  return (
    <Stack gap={8}>
      <span className="text-12 font-medium text-ink">
        {t("team.access_title", { member: words.members })}
      </span>
      {reachesAnybody(availability) ? (
        <>
          <Hint>{t("team.access_body", words)}</Hint>
          <AvailabilityRows availability={availability} />
        </>
      ) : (
        <Hint>{t("team.access_nobody", words)}</Hint>
      )}
      {broad && (
        <InlineNotice
          tone="warn"
          title={t(`team.access_broad.${broad}_title`, words)}
        >
          {t(`team.access_broad.${broad}`, words)}
        </InlineNotice>
      )}
    </Stack>
  );
}

const STEP_STATE = {
  pending: "pending",
  running: "current",
  done: "done",
  failed: "failed",
  skipped: "pending",
} as const;

function StepList({
  runs,
  names,
}: {
  runs: readonly StepRun[];
  names: WorkforceNames;
}) {
  const t = useTranslations("agent_workforce");
  const label = (step: WorkforceStep): string =>
    t(`step.${step.kind.replace(".", "_")}`, {
      agent: names.agent(step.agent),
      subject:
        step.kind === "agent.capability"
          ? names.capability(step.subject ?? "")
          : names.agent(step.subject ?? ""),
    });
  const meta = (run: StepRun): string | undefined => {
    if (run.state === "failed") return run.error;
    if (run.step.unavailable) {
      return t(`step.unavailable_${run.step.unavailable}`);
    }
    if (run.state === "skipped") return t("step.skipped");
    // Said before the step runs: the kernel will ask for a confirmation.
    const reach = run.step.confirmation;
    if (reach && run.state === "pending") {
      return t("step.reach_confirmation", {
        leads: reach.leads.map(names.agent).join(", "),
        members: reach.exposed
          .map((entry) => names.agent(entry.member))
          .join(", "),
        systems: [
          ...new Set(reach.exposed.flatMap((entry) => entry.capabilities)),
        ]
          .map(names.capability)
          .join(", "),
      });
    }
    // What an identity step changes on an agent that exists.
    return run.step.changes?.length
      ? t("step.changes", {
          fields: run.step.changes
            .map((field) =>
              t.has(`field.${field}`) ? t(`field.${field}`) : field,
            )
            .join(", "),
        })
      : undefined;
  };
  return (
    <VerticalSteps
      steps={runs.map((run) => ({
        label: label(run.step),
        state: STEP_STATE[run.state],
        meta: meta(run),
      }))}
    />
  );
}

function Notices({
  state,
  names,
}: {
  state: WorkforcePlanState & {
    result: NonNullable<WorkforcePlanState["result"]>;
  };
  names: WorkforceNames;
}) {
  const t = useTranslations("agent_workforce");
  const { plan, issues } = state.result;
  const text = (code: string, fallback: string) => {
    const key = `issue.${code.replace("workforce.", "")}`;
    return t.has(key) ? t(key) : fallback;
  };
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = new Map(
    issues
      .filter((issue) => issue.severity === "warning")
      .map((issue) => [issue.code, issue.message]),
  );
  return (
    <>
      {errors.length > 0 && (
        <InlineNotice tone="down" title={t("preview.errors_title")}>
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {errors.map((issue) => (
              <li key={`${issue.code}:${issue.path}`}>
                {text(issue.code, issue.message)}
              </li>
            ))}
          </ul>
        </InlineNotice>
      )}
      {plan.open_points.length > 0 && (
        <InlineNotice tone="warn" title={t("preview.open_points_title")}>
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {plan.open_points.map((point, index) => (
              <li key={index}>
                {point.agent ? `${names.agent(point.agent)}: ` : ""}
                {point.text}
              </li>
            ))}
          </ul>
        </InlineNotice>
      )}
      {warnings.size > 0 && (
        <InlineNotice tone="info" title={t("preview.warnings_title")}>
          <ul className="m-0 flex list-none flex-col gap-4 p-0">
            {[...warnings].map(([code, message]) => (
              <li key={code}>{text(code, message)}</li>
            ))}
          </ul>
        </InlineNotice>
      )}
    </>
  );
}

function Relations({
  plan,
  names,
  disabled,
  teamConsultation,
  onChange,
}: {
  plan: WorkforcePlan;
  names: WorkforceNames;
  disabled: boolean;
  /** The team itself lets the lead ask its members. */
  teamConsultation: boolean;
  onChange: (plan: WorkforcePlan) => void;
}) {
  const t = useTranslations("agent_workforce");
  // What a team means is said once, in the words of the canvas.
  const tOrg = useTranslations("agent_org");
  if (plan.teams.length === 0 && plan.consultations.length === 0) return null;
  return (
    <Stack gap={8}>
      <span className="text-13 font-medium text-ink">
        {t("preview.relations")}
      </span>
      <ul className="m-0 flex list-none flex-col p-0">
        {plan.teams.map((team) => (
          <li
            key={`team:${team.lead}`}
            className="border-b border-line py-8 text-13 text-text"
          >
            {t("preview.team", {
              lead: names.agent(team.lead),
              members: team.members.map(names.agent).join(", "),
            })}
            {teamConsultation && (
              <span className="mt-4 block text-12 text-meta">
                {tOrg("team.meaning", {
                  lead: names.agent(team.lead),
                  members: team.members.map(names.agent).join(", "),
                })}
              </span>
            )}
            {teamConsultation && (
              <div className="mt-8">
                <TeamAccess
                  plan={plan}
                  lead={team.lead}
                  members={team.members}
                  names={names}
                />
              </div>
            )}
          </li>
        ))}
        {membersWithSeveralLeads(plan, names.teams).map((entry) => (
          <li
            key={`leads:${entry.member}`}
            className="border-b border-line py-8 text-12 text-meta"
          >
            {t("preview.several_leads", {
              member: names.agent(entry.member),
              leads: entry.leads.map(names.agent).join(", "),
            })}
          </li>
        ))}
        {plan.consultations.map((pair) => (
          <li
            key={`consult:${pair.from}:${pair.to}`}
            className="flex flex-col gap-6 border-b border-line py-8 text-13 text-text"
          >
            <Row justify="between" align="center" gap={8}>
              <span className="min-w-0 flex-1">
                {t("preview.consultation", {
                  from: names.agent(pair.from),
                  to: names.agent(pair.to),
                })}
              </span>
              <IconButton
                icon="x"
                size={26}
                label={t("preview.remove_consultation")}
                disabled={disabled}
                onClick={() =>
                  onChange(withoutConsultation(plan, pair.from, pair.to))
                }
              />
            </Row>
            <Select
              aria-label={t("preview.disclosure_label", {
                to: names.agent(pair.to),
              })}
              value={pair.disclosure}
              disabled={disabled}
              onChange={(level) =>
                onChange(withDisclosure(plan, pair.from, pair.to, level))
              }
              options={WORKFORCE_DISCLOSURES.map((level) => ({
                value: level,
                label: t(`disclosure.${level}`),
              }))}
            />
          </li>
        ))}
      </ul>
      <Hint>
        {t(
          teamConsultation
            ? "preview.relations_hint_team"
            : "preview.relations_hint",
        )}
      </Hint>
    </Stack>
  );
}

/**
 * What the plan would replace on an agent that exists, old beside new. No
 * field is ticked until the administrator ticks it, and only ticked fields are
 * overwritten. A field that is empty today is filled without a tick
 * (`fills_empty`): it is listed without a checkbox, so nothing suggests
 * that unticking it would keep it empty.
 */
function Proposals({
  proposals,
  disabled,
  onConfirm,
}: {
  proposals: readonly WorkforceProposal[];
  disabled: boolean;
  onConfirm: (proposal: WorkforceProposal, confirmed: boolean) => void;
}) {
  const t = useTranslations("agent_workforce");
  if (proposals.length === 0) return null;
  const fieldLabel = (field: string): string =>
    t.has(`field.${field}`) ? t(`field.${field}`) : field;
  return (
    <Stack gap={8}>
      <span className="text-13 font-medium text-ink">
        {t("proposals.title")}
      </span>
      <Hint>{t("proposals.hint")}</Hint>
      <ul className="m-0 flex list-none flex-col p-0">
        {proposals.map((proposal) => (
          <li
            key={proposal.field}
            className="flex flex-col gap-6 border-b border-line py-8"
          >
            {proposal.fills_empty ? (
              <span className="text-13 text-text">
                {t("proposals.fill", { field: fieldLabel(proposal.field) })}
              </span>
            ) : (
              <Checkbox
                checked={proposal.confirmed}
                disabled={disabled}
                onChange={(event) => onConfirm(proposal, event.target.checked)}
                label={t("proposals.overwrite", {
                  field: fieldLabel(proposal.field),
                })}
              />
            )}
            {(["before", "after"] as const).map((side) => (
              <div key={side} className="flex flex-col gap-2">
                <span className="text-12 text-meta">
                  {t(`proposals.${side}`)}
                </span>
                <span className="line-clamp-4 text-13 whitespace-pre-wrap text-text">
                  {proposalText(proposal[side]) || t("proposals.empty")}
                </span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </Stack>
  );
}

const STAGE_TONE: Record<ConnectStage, "ok" | "warn" | "rest"> = {
  connected: "ok",
  setup: "warn",
  install: "rest",
};

/**
 * The systems the plan needs, each with where it stands and the way to
 * connect it. Skipping is fine: a plan applies without them, and what is not
 * connected says so here.
 */
function Systems({
  systems,
  names,
  disabled,
  onConnect,
}: {
  systems: readonly PlanSystem[];
  names: WorkforceNames;
  disabled: boolean;
  onConnect: (system: PlanSystem) => void;
}) {
  const t = useTranslations("agent_workforce");
  if (systems.length === 0) return null;
  return (
    <Stack gap={8}>
      <span className="text-13 font-medium text-ink">{t("systems.title")}</span>
      <ul className="m-0 flex list-none flex-col p-0">
        {systems.map((system) => {
          const stage = connectStageOfState(system.capability.state);
          return (
            <li
              key={system.capability.id}
              className="flex flex-col gap-4 border-b border-line py-8"
            >
              <Row justify="between" align="center" gap={8}>
                <span className="min-w-0 flex-1 text-13 text-ink">
                  {system.capability.name}
                </span>
                <Status tone={STAGE_TONE[stage]}>
                  {t(`systems.stage_${stage}`)}
                </Status>
              </Row>
              <Row justify="between" align="center" gap={8}>
                <span className="min-w-0 flex-1 text-12 text-meta">
                  {system.requiredBy
                    ? t("systems.required_by", {
                        systems: system.requiredBy.join(", "),
                      })
                    : t("systems.for", {
                        agents: system.agents.map(names.agent).join(", "),
                      })}
                </span>
                <Button
                  size={32}
                  variant={stage === "connected" ? "ghost" : "secondary"}
                  disabled={disabled}
                  onClick={() => onConnect(system)}
                >
                  {t(
                    stage === "connected"
                      ? "systems.review"
                      : "systems.connect",
                  )}
                </Button>
              </Row>
            </li>
          );
        })}
      </ul>
      <Hint>{t("systems.hint")}</Hint>
    </Stack>
  );
}

/**
 * The workforce plan beside the canvas. The agents of the plan stand in the
 * org chart as drafts; this panel says what stays open, edits the agent
 * that is selected there, lists the calls and runs them.
 */
export function WorkforcePlanPanel({
  state,
  names,
  selected,
  onConnect,
}: {
  state: WorkforcePlanState;
  names: WorkforceNames;
  /** Slug of the agent selected on the canvas, if it is part of the plan. */
  selected: string | null;
  /** Open the wizard for a system, with the names of the agents that get it. */
  onConnect: (pluginId: string, agents: string[]) => void;
}) {
  const t = useTranslations("agent_workforce");
  const [prompt, setPrompt] = useState("");
  const { result, runs, phase } = state;
  if (!result) return null;
  const planned = { ...state, result };
  const { plan } = result;
  const working = phase === "thinking" || phase === "applying";
  const locked = working || state.checking;
  const counts = countRuns(runs);
  const runnable = runs.filter((run) => run.state === "pending").length;
  const agent =
    plan.agents.find((entry) => entry.slug === selected) ?? plan.agents[0];
  const change = (next: WorkforcePlan) => void state.edit(next);
  const capability = (id: string) =>
    result.capabilities?.find((entry) => entry.id === id);
  // A system the store only offers is in no catalog yet; the plan names it.
  const planNames: WorkforceNames = {
    ...names,
    capability: (id) => capability(id)?.name ?? names.capability(id),
  };
  const systems = planSystems(plan, result.capabilities ?? []);
  const waiting = systems.some(
    (system) => connectStageOfState(system.capability.state) !== "connected",
  );
  const templateName = (
    template: WorkforcePlan["agents"][number]["template"],
  ): string | undefined => {
    if (!template) return undefined;
    const source = capability(template.capability);
    const name = source?.templates?.find(
      (entry) => entry.id === template.id,
    )?.name;
    return name && source ? `${name} (${source.name})` : undefined;
  };
  // Nothing on the instance remembers a system nobody installed: the wish
  // lives in this plan only, and closing the plan has to say so.
  const notInstalled = systems.filter(
    (system) => connectStageOfState(system.capability.state) === "install",
  );
  const systemsList = (
    <Systems
      systems={systems}
      names={planNames}
      disabled={working}
      onConnect={(system) =>
        onConnect(system.capability.id, system.agents.map(names.agent))
      }
    />
  );

  if (phase === "done") {
    return (
      <Pane title={t("panel.title")} tone={counts.failed > 0 ? "warn" : "ok"}>
        <Stack gap={16}>
          <ResultReceipt
            applied={t("result.applied", { count: counts.done })}
            skipped={
              counts.skipped > 0
                ? t("result.skipped", { count: counts.skipped })
                : undefined
            }
            failed={
              counts.failed > 0
                ? t("result.failed", { count: counts.failed })
                : undefined
            }
            note={t(
              counts.failed > 0 ? "result.note_failed" : "result.note_ok",
            )}
          />
          <StepList runs={runs} names={planNames} />
          {notInstalled.length > 0 && (
            <InlineNotice tone="warn" title={t("result.open_systems_title")}>
              {t("result.open_systems_body", {
                systems: notInstalled
                  .map((system) => system.capability.name)
                  .join(", "),
              })}
            </InlineNotice>
          )}
          {systemsList}
          <Row gap={8}>
            {(counts.failed > 0 || waiting) && (
              <Button
                disabled={state.checking}
                onClick={() => void state.resume()}
              >
                {t("button.resume")}
              </Button>
            )}
            <Button variant="primary" onClick={state.discard}>
              {t("button.done")}
            </Button>
          </Row>
        </Stack>
      </Pane>
    );
  }

  return (
    <Pane title={t("panel.title")}>
      <Stack gap={16}>
        {plan.summary && (
          // A summary runs over several lines; the pane's one-line
          // description has no line height for that.
          <p className="m-0 text-13 leading-[1.5] text-text">{plan.summary}</p>
        )}
        {state.error !== null && <ErrorBlock error={state.error} />}
        <Notices state={planned} names={planNames} />
        {phase !== "applying" && systemsList}

        {agent && phase !== "applying" && (
          <Stack gap={8}>
            <Hint>{t("panel.select_hint")}</Hint>
            <WorkforceAgentCard
              key={agent.slug}
              agent={agent}
              isNew={state.drafts?.get(agent.slug) === "new"}
              standing={planAgentStanding(state.drafts, agent.slug)}
              capabilityName={planNames.capability}
              capabilityWrites={(id) => capability(id)?.writes === true}
              templateName={templateName(agent.template)}
              disabled={locked}
              onChange={(next) => change(updateAgent(plan, agent.slug, next))}
              onRemoveCapability={(id) =>
                change(withoutCapability(plan, agent.slug, id))
              }
              onRemove={() =>
                change(
                  withoutAgent(
                    plan,
                    agent.slug,
                    state.drafts?.get(agent.slug) === "new",
                  ),
                )
              }
            />
            <Proposals
              proposals={(result.proposals ?? []).filter(
                (proposal) => proposal.agent === agent.slug,
              )}
              disabled={locked}
              onConfirm={(proposal, confirmed) =>
                change(
                  withConfirmedChange(plan, agent.slug, proposal, confirmed),
                )
              }
            />
          </Stack>
        )}

        {phase !== "applying" && (
          <Relations
            plan={plan}
            names={planNames}
            disabled={locked}
            teamConsultation={result.team_consultation === true}
            onChange={change}
          />
        )}

        <Stack gap={8}>
          <span className="text-13 font-medium text-ink">
            {t("preview.steps", { count: runs.length })}
          </span>
          {runs.length === 0 ? (
            <Hint>
              {t(
                hasBlockingIssue(result.issues)
                  ? "preview.steps_blocked"
                  : "preview.steps_none",
              )}
            </Hint>
          ) : (
            <StepList runs={runs} names={planNames} />
          )}
        </Stack>

        {phase === "thinking" ? (
          <Row gap={10} align="center">
            <AgentDot size={18} thinking label={t("thinking.label")} />
            <span className="text-14 text-text">{t("thinking.label")}</span>
            {/* #52 — stops the change; the shown plan and the prompt stay. */}
            <Button variant="ghost" size={32} onClick={state.cancelGenerate}>
              {t("button.cancel")}
            </Button>
          </Row>
        ) : (
          phase === "preview" && (
            <Field
              label={t("prompt.follow_up_label")}
              hint={t("prompt.follow_up_hint")}
            >
              <TextArea
                rows={2}
                value={prompt}
                maxLength={MAX_WORKFORCE_PROMPT_CHARS}
                disabled={locked}
                placeholder={t("prompt.follow_up_placeholder")}
                onChange={(event) => setPrompt(event.target.value)}
              />
            </Field>
          )
        )}

        <Row gap={8}>
          <Button
            variant="primary"
            disabled={
              locked ||
              state.stale ||
              hasBlockingIssue(result.issues) ||
              runnable === 0
            }
            onClick={() => void state.apply()}
          >
            {t("button.apply", { count: runnable })}
          </Button>
          <Button
            disabled={locked || prompt.trim().length === 0}
            onClick={() =>
              void state
                .generate(prompt.trim())
                .then((planned) => planned && setPrompt(""))
            }
          >
            {t("button.change_plan")}
          </Button>
          <Button variant="ghost" disabled={working} onClick={state.discard}>
            {t("button.discard")}
          </Button>
        </Row>
      </Stack>
    </Pane>
  );
}
