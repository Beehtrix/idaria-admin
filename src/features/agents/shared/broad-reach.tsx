"use client";

import { useTranslations } from "next-intl";
import { type ReactElement, useCallback, useRef, useState } from "react";

import { ConfirmDialog, Hint, Stack } from "@/components/ui";
import {
  type BroadReachConfirmation,
  listAdminAgents,
  listAgentPluginCatalog,
} from "@/lib/core/agents";

import {
  accessKind,
  type BroadReachCheck,
  type BroadReachRefusal,
  broadReachRefusalOf,
  exposureLabels,
  isTeamReach,
  type SystemAccess,
} from "./broad-reach-refusal";

/** What the dialog calls agents and grants; empty until it could be read. */
type Labels = {
  agents: ReadonlyMap<string, string>;
  plugins: ReadonlyMap<string, string>;
};

const NO_LABELS: Labels = { agents: new Map(), plugins: new Map() };

/**
 * The names behind the slugs and plugin ids of a team refusal. A read that
 * fails leaves the map empty: the dialog then shows the slug or the id.
 */
async function readLabels(): Promise<Labels> {
  const [agents, plugins] = await Promise.all([
    listAdminAgents()
      .then((list) => list.agents.map((a) => [a.slug, a.name] as const))
      .catch(() => []),
    listAgentPluginCatalog()
      .then((list) => list.items.map((p) => [p.id, p.name] as const))
      .catch(() => []),
  ]);
  return { agents: new Map(agents), plugins: new Map(plugins) };
}

type Pending = {
  refusal: BroadReachRefusal;
  labels: Labels;
  agentName: string;
  answer: (confirmed: boolean) => void;
};

export type BroadReachGuard = <T>(
  agentName: string,
  write: (confirm: BroadReachConfirmation) => Promise<T>,
) => Promise<T | undefined>;

/**
 * #2054, spec 2042 §5.7: a write that gives an agent every connected system
 * needs the administrator's explicit confirmation. The kernel refuses it with
 * `broad_reach_confirmation_required`; `guard` turns that refusal into a
 * level-2 confirmation and repeats the write with `confirm = true`.
 *
 * The same confirmation covers a team (ADR 0384 in the core): where everyone
 * may use a lead, everyone gets what its members deliver with their own
 * rights. The dialog then names the members and the systems. A write can
 * meet several checks at once (a grant that gives an agent every system and
 * reaches everyone through its lead): the kernel lists them all, and the
 * dialog shows each one before the one confirmation that passes them.
 *
 * `guard(agentName, write)` runs `write(false)`. On the refusal it asks and
 * resolves with `write(true)`, or with `undefined` when the administrator
 * declined. Every other error is rethrown unchanged. Render `dialog` once.
 */
export function useBroadReachConfirm(
  /**
   * The name of an agent the kernel names by slug, where the caller knows
   * it. Otherwise the dialog reads the agents itself; the slug is the last
   * resort.
   */
  knownName?: (slug: string) => string | undefined,
): {
  guard: BroadReachGuard;
  dialog: ReactElement;
} {
  const t = useTranslations("agent_reach");
  // ADR-0401 — what each system is reached for, as the token binds it.
  const systemLabel = (system: SystemAccess): string => {
    const kind = accessKind(system);
    return kind === "writes"
      ? t("confirm.system_writes", { name: system.name })
      : kind === "reads"
        ? t("confirm.system_reads", { name: system.name })
        : t("confirm.system_access_unknown", { name: system.name });
  };
  const [pending, setPending] = useState<Pending | null>(null);
  // One dialog per question: a new refusal starts with an empty tick.
  const [asked, setAsked] = useState(0);
  const pendingRef = useRef<Pending | null>(null);

  const guard = useCallback<BroadReachGuard>(async (agentName, write) => {
    const attempt = (confirm: BroadReachConfirmation) =>
      write(confirm)
        .then((value) => ({ ok: true as const, value }))
        .catch((cause: unknown) => ({ ok: false as const, cause }));
    let result = await attempt(false);
    // Asked again for every refusal: a confirmation carries the token of the
    // refusal that was shown, and where the state changed in between, the
    // kernel refuses anew with what it would do now. That is shown and
    // confirmed afresh, never repeated silently.
    for (;;) {
      if (result.ok) return result.value;
      const refusal = broadReachRefusalOf(result.cause);
      if (!refusal) throw result.cause;
      // The kernel names agents by slug and grants by id, and a caller may
      // know only the slug: read the names before asking, so the question
      // is in the administrator's words.
      const labels = await readLabels();
      const confirmed = await new Promise<boolean>((resolve) => {
        const next = {
          refusal,
          labels,
          agentName: agentName || refusal.slug,
          answer: resolve,
        };
        pendingRef.current = next;
        setAsked((count) => count + 1);
        setPending(next);
      });
      if (!confirmed) return undefined;
      result = await attempt({ token: refusal.confirmToken });
    }
  }, []);

  const settle = (confirmed: boolean) => {
    const current = pendingRef.current;
    pendingRef.current = null;
    setPending(null);
    current?.answer(confirmed);
  };

  const labels = pending?.labels ?? NO_LABELS;
  const nameOf = (slug: string): string =>
    knownName?.(slug) ?? labels.agents.get(slug) ?? slug;
  // One confirmation passes every check of the write, so every check the
  // kernel names is shown before the administrator can confirm.
  const checks = pending?.refusal.checks ?? [];
  const several = checks.length > 1;
  const kindOf = (check: BroadReachCheck): string =>
    isTeamReach(check)
      ? check.change
      : check.change === "default_agent"
        ? "default"
        : "grant";
  const valuesOf = (check: BroadReachCheck) => ({
    // The agent this check is about. A write can concern several agents
    // (a grant to a plugin many hold); a check without a slug is about the
    // agent the caller named, which may itself be a slug.
    agent: nameOf(check.slug || (pending?.agentName ?? "")),
    count: check.connectedSystems,
    leads: check.leads.map(nameOf).join(", "),
    members: check.exposed.map((entry) => nameOf(entry.member)).join(", "),
  });
  const first = checks[0];
  const firstValues = first ? valuesOf(first) : undefined;
  const firstTeam = first !== undefined && isTeamReach(first);

  const dialog = (
    <ConfirmDialog
      key={asked}
      open={pending !== null}
      level={2}
      tone="warn"
      width={520}
      title={
        several
          ? t("confirm.several_title")
          : first
            ? t(`confirm.${kindOf(first)}_title`, firstValues)
            : ""
      }
      confirmLabel={
        several
          ? t("confirm.several_yes")
          : first
            ? t(firstTeam ? "confirm.team_yes" : `confirm.${kindOf(first)}_yes`)
            : ""
      }
      confirmVariant="primary"
      acknowledgeLabel={
        several
          ? t("confirm.several_acknowledge", { count: checks.length })
          : t(
              firstTeam ? "confirm.team_acknowledge" : "confirm.acknowledge",
              firstValues,
            )
      }
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
      onClose={() => settle(false)}
    >
      <Stack gap={16}>
        {pending?.refusal.stale && <Hint>{t("confirm.stale")}</Hint>}
        {several && (
          <span className="text-14 leading-[1.5] text-text">
            {t("confirm.several_body", { count: checks.length })}
          </span>
        )}
        {checks.map((check, index) => {
          const kind = kindOf(check);
          const values = valuesOf(check);
          const team = isTeamReach(check);
          return (
            <Stack key={`${check.change}:${String(index)}`} gap={8}>
              {several && (
                <span className="text-14 font-medium text-ink">
                  {t(`confirm.${kind}_title`, values)}
                </span>
              )}
              <span className="text-14 leading-[1.5] text-text">
                {t(`confirm.${kind}_body`, values)}
              </span>
              {team && (
                // What exactly everyone would reach, member by member.
                <ul className="m-0 flex list-none flex-col gap-4 p-0">
                  {check.exposed.map((entry) => (
                    <li key={entry.member} className="text-13 text-text">
                      {t("confirm.team_exposed", {
                        member: nameOf(entry.member),
                        what: exposureLabels(
                          entry,
                          labels.plugins,
                          systemLabel,
                        ).join(", "),
                      })}
                    </li>
                  ))}
                </ul>
              )}
              {team && <Hint>{t("confirm.team_hint", values)}</Hint>}
              {check.target && (
                <Hint>
                  {t("confirm.default_target", {
                    who: check.target.principal ?? t("confirm.target_everyone"),
                    where: check.target.channelType
                      ? t("confirm.target_channel", {
                          channel: check.target.channelType,
                        })
                      : t("confirm.target_every_channel"),
                  })}
                </Hint>
              )}
              {!team && check.systems.length > 0 && (
                <Hint>
                  {t("confirm.systems", {
                    systems: (check.systemAccess.length > 0
                      ? check.systemAccess.map(systemLabel)
                      : check.systems
                    ).join(", "),
                  })}
                </Hint>
              )}
              {!team && check.capabilities.length > 0 && (
                <Hint>
                  {t("confirm.capabilities", {
                    capabilities: check.capabilities.join(", "),
                  })}
                </Hint>
              )}
            </Stack>
          );
        })}
      </Stack>
    </ConfirmDialog>
  );

  return { guard, dialog };
}
