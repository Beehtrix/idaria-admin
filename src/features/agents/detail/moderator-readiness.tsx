"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import { Hint, InlineNotice, Mono, Status, TextLink } from "@/components/ui";
import { useHasCapability } from "@/lib/admin-capabilities-context";
import {
  type AdminAgentDto,
  getAgentTeamsIdentity,
  parseTeamsIdentityErrorCode,
} from "@/lib/core/agents";
import {
  isModeratorIssueRule,
  issueAxis,
  loadModerationEngineStatus,
  MODERATOR_PERSONALITY_MAX,
  MODERATOR_PERSONALITY_MIN,
  type ModeratorContractIssue,
} from "@/lib/core/moderators";

import {
  channelLabel,
  engineGrantState,
  type EngineLoad,
  moderatorChannels,
  type TeamsReadiness,
} from "./moderator-logic";

/** An unready moderator is checked again while the page is open. */
const READINESS_POLL_MS = 15_000;

export function pluginHref(pluginId: string): string {
  return `/capabilities/plugins/${encodeURIComponent(pluginId)}`;
}

export function useModeratorTeams(slug: string): TeamsReadiness {
  // ADR 0398 — without the Microsoft 365 connector there is no Teams identity
  // to ask for; the own bots on other channels still count.
  const teamsIdentity = useHasCapability("teamsProvisioner");
  const [state, setState] = useState<TeamsReadiness>("loading");
  useEffect(() => {
    if (!teamsIdentity) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const next: TeamsReadiness = await getAgentTeamsIdentity(slug)
        .then((status): TeamsReadiness =>
          status.state === "installed"
            ? "ready"
            : status.state === "failed"
              ? "failed"
              : "provisioning",
        )
        .catch((error: unknown): TeamsReadiness =>
          parseTeamsIdentityErrorCode(error) === "teams_identity_not_found"
            ? "missing"
            : "unknown",
        );
      if (cancelled) return;
      setState(next);
      if (next !== "ready")
        timer = setTimeout(() => void tick(), READINESS_POLL_MS);
    };
    void tick();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [slug, teamsIdentity]);
  return teamsIdentity ? state : "missing";
}

/** One read of the instance's engine status; `revision` reads it again. */
export function useModerationEngine(revision: number): EngineLoad {
  const [load, setLoad] = useState<EngineLoad>({ phase: "loading" });
  useEffect(() => {
    let cancelled = false;
    loadModerationEngineStatus()
      .then((status) => {
        if (!cancelled) setLoad({ phase: "loaded", status });
      })
      .catch(() => {
        // "Cannot tell" must never read as "no engine installed".
        if (!cancelled) setLoad({ phase: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [revision]);
  return load;
}

/** What is wrong with the instance's engine; nothing while it is ready. */
export function EngineNotice({ engine }: { engine: EngineLoad }) {
  const t = useTranslations("agent_detail");
  if (engine.phase === "loading") return null;
  if (engine.phase === "failed") {
    return (
      <InlineNotice tone="warn" title={t("moderator.engine.load_failed")} />
    );
  }
  const { status } = engine;
  if (status.state === "ready") return null;
  if (status.state === "none") {
    return (
      <InlineNotice
        tone="warn"
        title={t("moderator.engine.none")}
        actions={
          <TextLink href="/capabilities/plugins" icon="arrow-right">
            {t("moderator.engine.open_store")}
          </TextLink>
        }
      />
    );
  }
  if (status.state === "ambiguous") {
    return (
      <InlineNotice
        tone="warn"
        title={t("moderator.engine.ambiguous", {
          plugins: status.pluginIds.join(", "),
        })}
      />
    );
  }
  return (
    <InlineNotice
      tone="warn"
      title={t(`moderator.engine.unusable.${status.reason}`, {
        plugin: status.pluginId,
      })}
      actions={
        <TextLink href={pluginHref(status.pluginId)} icon="arrow-right">
          {t("moderator.engine.open_plugin")}
        </TextLink>
      }
    >
      {status.engineReason !== null && (
        // The plugin's own words are not ours to translate: label, then text.
        <span className="flex flex-col gap-4">
          <span>{t("moderator.engine.reason_label")}</span>
          <Mono size={12}>{status.engineReason}</Mono>
        </span>
      )}
    </InlineNotice>
  );
}

/** "Ready on …" or "Not ready" with each open reason and where to fix it. */
export function ModeratorReadiness({
  agent,
  teams,
  engine,
  onOpenTab,
}: {
  agent: Pick<AdminAgentDto, "plugins" | "own_bot_channels">;
  teams: TeamsReadiness;
  engine: EngineLoad;
  onOpenTab: (tab: "teams" | "engine") => void;
}) {
  const t = useTranslations("agent_detail");
  const format = useFormatter();
  const teamsIdentity = useHasCapability("teamsProvisioner");
  if (teams === "loading" || engine.phase === "loading") {
    return <Hint>{t("moderator.readiness.checking")}</Hint>;
  }
  const engineReady =
    engine.phase === "loaded" && engine.status.state === "ready";
  const grant = engineGrantState(agent, engine);
  const channels = moderatorChannels(agent, teams);
  const list = format.list(channels.map(channelLabel), { type: "conjunction" });

  if (channels.length > 0 && engineReady && grant === "attached") {
    return (
      <Status tone="ok">
        {t("moderator.readiness.ready_on", { channels: list })}
      </Status>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <Status tone="warn">{t("moderator.readiness.not_ready")}</Status>
      <ul className="m-0 flex list-disc flex-col gap-4 pl-18 text-13 text-text">
        {channels.length === 0 ? (
          <li>
            {teams === "provisioning" || teams === "failed"
              ? t(`moderator.readiness.teams_${teams}`)
              : t(
                  teamsIdentity
                    ? "moderator.readiness.no_bot"
                    : "moderator.readiness.no_bot_without_teams",
                )}{" "}
            <TextLink onClick={() => onOpenTab("teams")}>
              {t("moderator.readiness.open_channels")}
            </TextLink>
          </li>
        ) : (
          <li>{t("moderator.readiness.bot_on", { channels: list })}</li>
        )}
        {!engineReady && <li>{t("moderator.readiness.engine_not_ready")}</li>}
        {engineReady && (grant === "missing" || grant === "disabled") && (
          <li>
            {t(`moderator.readiness.engine_${grant}`)}{" "}
            <TextLink onClick={() => onOpenTab("engine")}>
              {t("moderator.readiness.fix")}
            </TextLink>
          </li>
        )}
      </ul>
    </div>
  );
}

/** `(issue) => sentence` for one finding of a contract refusal. */
export function useModeratorIssueText() {
  const t = useTranslations("agent_detail");
  const tAgents = useTranslations("agents");
  return useCallback(
    (issue: ModeratorContractIssue): string => {
      if (!isModeratorIssueRule(issue.rule)) {
        return t("moderator.issue.unknown", { detail: issue.message });
      }
      const axis = issueAxis(issue.path);
      const axisName = axis ? tAgents(`axis.${axis}.label`) : issue.path;
      if (issue.rule === "personality_axis_above_bound") {
        return t("moderator.issue.personality_axis_above_bound", {
          axis: axisName,
          bound: axis ? (MODERATOR_PERSONALITY_MAX[axis] ?? 0) : 0,
        });
      }
      if (issue.rule === "personality_axis_below_bound") {
        return t("moderator.issue.personality_axis_below_bound", {
          axis: axisName,
          bound: axis ? (MODERATOR_PERSONALITY_MIN[axis] ?? 0) : 0,
        });
      }
      const reason = t(`moderator.issue.${issue.rule}`);
      return issue.excerpt
        ? t("moderator.issue.with_excerpt", {
            reason,
            excerpt: issue.excerpt,
          })
        : reason;
    },
    [t, tAgents],
  );
}
