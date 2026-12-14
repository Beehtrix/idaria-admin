"use client";

import { useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import {
  Button,
  ConfirmAction,
  ErrorBlock,
  Hint,
  InlineNotice,
  Mono,
  Pane,
  Row,
  Select,
  Skeleton,
  Status,
} from "@/components/ui";
import {
  addWorkingMode,
  getAgentGraph,
  listSkills,
  removeWorkingMode,
  type SkillNode,
  type SkillRisk,
} from "@/lib/core/agent-builder";
import {
  type ModeratorContractIssue,
  parseModeratorRefusal,
} from "@/lib/core/moderators";
import { useResource } from "@/lib/use-resource";

import { uniqueIssues } from "./moderator-logic";
import { useModeratorIssueText } from "./moderator-readiness";
import { useAgentErrorText } from "./use-agent-error-text";

function isRisky(skill: SkillNode | undefined): boolean {
  return (
    skill?.verdict?.severity === "high_risk" || (skill?.risks?.length ?? 0) > 0
  );
}

function riskCodes(skill: SkillNode | undefined): string[] {
  const fromVerdict = skill?.verdict?.riskCodes ?? [];
  return fromVerdict.length > 0
    ? fromVerdict
    : (skill?.risks ?? []).map((risk) => risk.code);
}

function useRiskLabels() {
  const t = useTranslations("skills");
  return useCallback(
    (codes: readonly string[]) =>
      codes
        .map((code) => (t.has(`risk.${code}`) ? t(`risk.${code}`) : code))
        .join(", "),
    [t],
  );
}

/**
 * Working modes (the route keeps the working-mode name, #2051): skills the
 * per-turn router may pick, composed beneath the agent's identity; they never
 * change who answers. A moderator gets them only as moderation methods; the
 * kernel refuses the rest with findings (ADR 0023 §1).
 */
export function WorkingModesPane({
  slug,
  moderator = false,
}: {
  slug: string;
  moderator?: boolean;
}) {
  const t = useTranslations("agent_detail");
  const errorText = useAgentErrorText();
  const issueText = useModeratorIssueText();
  const riskLabels = useRiskLabels();
  const graph = useResource(() => getAgentGraph(slug), [slug]);
  const skills = useResource(() => listSkills(), []);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issues, setIssues] = useState<ModeratorContractIssue[]>([]);
  const [lastRisks, setLastRisks] = useState<SkillRisk[]>([]);
  const prefix = moderator ? "working_mode.moderator" : "working_mode";

  if (graph.error !== undefined && !graph.data) {
    return (
      <ErrorBlock
        title={t(`${prefix}.title`)}
        what={errorText(graph.error)}
        error={graph.error}
        onRetry={() => void graph.reload()}
      />
    );
  }
  if (!graph.data) return <Skeleton height={180} />;

  // The attached list comes from the agent, so a catalogue failure never
  // hides (and makes unremovable) a mode that is in effect.
  const attached = graph.data.agent.workingModeIds ?? [];
  const byId = new Map((skills.data?.skills ?? []).map((s) => [s.id, s]));
  const available = (skills.data?.skills ?? []).filter(
    (skill) => !attached.includes(skill.id),
  );
  const chosen = byId.get(choice);

  async function run(op: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    setIssues([]);
    await op()
      .then(async () => {
        setChoice("");
        await graph.reload();
      })
      .catch((cause: unknown) => {
        const refusal = parseModeratorRefusal(cause);
        if (refusal?.kind === "contract")
          setIssues(uniqueIssues(refusal.issues));
        else setError(errorText(cause));
      });
    setBusy(false);
  }

  const attach = () =>
    run(async () => {
      setLastRisks([]);
      const link = await addWorkingMode(slug, choice);
      setLastRisks(link.risks);
    });

  return (
    <Pane flush title={t(`${prefix}.title`)} description={t(`${prefix}.hint`)}>
      <div className="flex flex-col gap-10 px-18 pb-14">
        {attached.length === 0 ? (
          <Hint>{t(`${prefix}.empty`)}</Hint>
        ) : (
          attached.map((id) => {
            const skill = byId.get(id);
            return (
              <Row key={id} gap={12}>
                <span className="text-14 text-ink">{skill?.name ?? id}</span>
                {skill && (
                  <Mono size={12} color="meta">
                    {skill.slug}
                  </Mono>
                )}
                {isRisky(skill) && (
                  <Status tone="warn" size={12}>
                    {t("working_mode.flagged", {
                      codes: riskLabels(riskCodes(skill)),
                    })}
                  </Status>
                )}
                <Button
                  size={32}
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void run(() => removeWorkingMode(slug, id))}
                >
                  {t("working_mode.remove")}
                </Button>
              </Row>
            );
          })
        )}
      </div>
      <div className="flex flex-col gap-10 border-t border-line px-18 py-14">
        {skills.error !== undefined && !skills.data ? (
          <Hint>{t("working_mode.catalog_unavailable")}</Hint>
        ) : (
          <Row align="end">
            <Select
              searchable
              className="w-420"
              aria-label={t("working_mode.add_label")}
              placeholder={
                available.length === 0
                  ? t("working_mode.none_available")
                  : t("working_mode.choose")
              }
              disabled={busy || available.length === 0}
              value={choice}
              options={available.map((skill) => ({
                value: skill.id,
                label: skill.name,
                description: isRisky(skill)
                  ? t("working_mode.flagged", {
                      codes: riskLabels(riskCodes(skill)),
                    })
                  : skill.slug,
              }))}
              onChange={setChoice}
            />
            {!moderator && isRisky(chosen) ? (
              <ConfirmAction
                level={2}
                tone="warn"
                title={t("working_mode.confirm_title")}
                confirmLabel={t("working_mode.confirm_attach")}
                confirmVariant="primary"
                acknowledgeLabel={t("working_mode.confirm_acknowledge")}
                onConfirm={attach}
                trigger={({ start }) => (
                  <Button disabled={busy} onClick={start}>
                    {t("working_mode.add")}
                  </Button>
                )}
              >
                {t("working_mode.confirm_body", {
                  codes: riskLabels(riskCodes(chosen)),
                })}
              </ConfirmAction>
            ) : (
              <Button
                disabled={choice === ""}
                loading={busy}
                onClick={() => void attach()}
              >
                {t("working_mode.add")}
              </Button>
            )}
          </Row>
        )}
        {lastRisks.length > 0 && (
          <InlineNotice
            tone="warn"
            title={t("working_mode.attached_flagged", {
              codes: riskLabels(lastRisks.map((risk) => risk.code)),
            })}
          />
        )}
        {issues.length > 0 && (
          <InlineNotice tone="down" title={t("working_mode.moderator.refused")}>
            <ul className="m-0 flex list-disc flex-col gap-4 pl-18">
              {issues.map((issue, index) => (
                <li key={`${issue.path}:${issue.rule}:${String(index)}`}>
                  {issueText(issue)}
                </li>
              ))}
            </ul>
          </InlineNotice>
        )}
        {error && <ErrorBlock what={error} />}
      </div>
    </Pane>
  );
}
