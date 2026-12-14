"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  Button,
  Checkbox,
  ErrorBlock,
  Hint,
  InlineNotice,
  Pane,
  Row,
  SkeletonLines,
  Stack,
  Status,
} from "@/components/ui";
import {
  type AdminAgentDto,
  blueprintOfAgent,
  listAdminAgents,
  listAgentPluginCatalog,
  STANDARD_BLUEPRINT,
  toggleAgentPlugin,
} from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { useBroadReachConfirm } from "../agents/shared/broad-reach";
import { grantOrder } from "./grant-order";
import { uploadTypesText } from "./turn-uploads";

type Outcome = {
  granted: AdminAgentDto[];
  /** The administrator declined the broad-reach confirmation. */
  refused: AdminAgentDto[];
  failed: { agent: AdminAgentDto; error: unknown }[];
};

/**
 * Spec 2042 §5.2 / INV-8: installing a capability plugin grants it to no
 * agent; the administrator picks the agents here, nothing is preselected.
 * Standard agents only: other blueprints hold no capabilities.
 *
 * A grant that would give an agent every connected system is refused with
 * `broad_reach_confirmation_required`; `useBroadReachConfirm` asks the
 * admin and repeats the grant with `confirmBroadReach`. A declined
 * confirmation leaves that agent ungranted.
 */
export function GrantToAgents({
  pluginId,
  pluginName,
  uploadTypes = null,
}: {
  pluginId: string;
  pluginName: string;
  /** ADR-0415: file types the plugin reads from what people send an agent;
   *  assigning it is the consent, so the step says it. */
  uploadTypes?: readonly string[] | null;
}) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const broadReach = useBroadReachConfirm();
  const sources = useResource(
    () =>
      Promise.all([listAgentPluginCatalog(), listAdminAgents()]).then(
        ([catalog, agents]) => ({ catalog: catalog.items, agents }),
      ),
    [pluginId],
  );
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const order = useMemo(
    () => grantOrder(sources.data?.catalog ?? [], pluginId),
    [sources.data, pluginId],
  );
  const agents = useMemo(
    () =>
      (sources.data?.agents.agents ?? []).filter(
        (agent) => blueprintOfAgent(agent) === STANDARD_BLUEPRINT,
      ),
    [sources.data],
  );

  // No agent runtime yet (503): nobody to grant to, the step stays away.
  if (sources.error instanceof ApiError && sources.error.status === 503) {
    return null;
  }
  if (sources.error !== undefined) {
    return (
      <InlineNotice
        tone="warn"
        title={t("grant_agents.load_failed")}
        actions={
          <Button size={32} onClick={() => void sources.reload()}>
            {t("button.retry")}
          </Button>
        }
      >
        {t("grant_agents.load_failed_hint")}
      </InlineNotice>
    );
  }
  if (!sources.data) {
    return (
      <Pane pad={16}>
        <SkeletonLines />
      </Pane>
    );
  }
  // Only capability plugins are offered; a channel or a model never is.
  if (!order.includes(pluginId)) return null;

  const holds = (agent: AdminAgentDto) =>
    agent.plugins.some((row) => row.id === pluginId && row.enabled);

  const toggle = (slug: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });

  const grantTo = async (agent: AdminAgentDto, result: Outcome) => {
    for (const id of order) {
      const done = await broadReach
        .guard(agent.name, (confirmBroadReach) =>
          toggleAgentPlugin(agent.slug, id, true, { confirmBroadReach }),
        )
        .then((value) => ({ ok: true as const, declined: value === undefined }))
        .catch((cause: unknown) => ({ ok: false as const, cause }));
      if (!done.ok) {
        result.failed.push({ agent, error: done.cause });
        return;
      }
      if (done.declined) {
        result.refused.push(agent);
        return;
      }
    }
    result.granted.push(agent);
  };

  const grant = async () => {
    setBusy(true);
    const result: Outcome = { granted: [], refused: [], failed: [] };
    for (const agent of agents.filter((entry) => selected.has(entry.slug))) {
      await grantTo(agent, result);
    }
    setSelected(new Set());
    setOutcome(result);
    await sources.reload();
    setBusy(false);
  };

  return (
    <Pane
      title={t("grant_agents.title")}
      description={t("grant_agents.hint", { plugin: pluginName })}
      pad={16}
      gap={12}
    >
      <Stack>
        {uploadTypes && (
          <InlineNotice
            tone="info"
            icon="upload"
            title={t("grant_agents.reads_uploads")}
          >
            {t("grant_agents.reads_uploads_body", {
              types: uploadTypesText(uploadTypes),
            })}
          </InlineNotice>
        )}
        {agents.length === 0 ? (
          <Hint>{t("grant_agents.no_agents")}</Hint>
        ) : (
          agents.map((agent) => {
            const already = holds(agent);
            return (
              <Row key={agent.slug} gap={10}>
                <Checkbox
                  checked={already || selected.has(agent.slug)}
                  disabled={already || busy}
                  label={agent.name}
                  onChange={() => toggle(agent.slug)}
                />
                {already && <Hint>{t("grant_agents.already")}</Hint>}
              </Row>
            );
          })
        )}
        {agents.length > 0 && (
          <Row>
            <Button
              variant="primary"
              size={32}
              loading={busy}
              disabled={selected.size === 0}
              onClick={() => void grant()}
            >
              {t("grant_agents.submit")}
            </Button>
          </Row>
        )}
        {outcome && outcome.granted.length > 0 && (
          <Status tone="ok">
            {t("grant_agents.done", {
              agents: format.list(outcome.granted.map((agent) => agent.name)),
            })}
          </Status>
        )}
        {outcome?.refused.map((agent) => (
          <Hint key={agent.slug}>
            {t("grant_agents.declined", {
              agent: agent.name,
              plugin: pluginName,
            })}
          </Hint>
        ))}
        {outcome?.failed.map(({ agent, error }) => (
          <ErrorBlock
            key={agent.slug}
            error={error}
            what={t("grant_agents.failed", { agent: agent.name })}
          />
        ))}
      </Stack>
      {broadReach.dialog}
    </Pane>
  );
}
