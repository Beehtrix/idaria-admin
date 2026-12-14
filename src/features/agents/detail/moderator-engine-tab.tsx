"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Hint,
  Pane,
  Row,
  Skeleton,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import { type AdminAgentDto, replaceAgentPlugins } from "@/lib/core/agents";
import { moderationEnginePluginId } from "@/lib/core/moderators";

import { engineGrantState, type EngineLoad } from "./moderator-logic";
import { pluginHref } from "./moderator-readiness";
import { useAgentErrorText } from "./use-agent-error-text";

/**
 * #2066 — the one grant a moderator may hold: the moderation engine. The
 * kernel attaches it; this tab shows the state and repairs a missing or
 * switched-off row.
 */
export function ModeratorEngineTab({
  agent,
  engine,
  onRepaired,
}: {
  agent: AdminAgentDto;
  engine: EngineLoad;
  onRepaired: () => Promise<void>;
}) {
  const t = useTranslations("agent_detail");
  const errorText = useAgentErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pluginId =
    engine.phase === "loaded" ? moderationEnginePluginId(engine.status) : null;
  const grant = engineGrantState(agent, engine);

  async function repair(id: string) {
    setBusy(true);
    setError(null);
    // The engine is the only grant a moderator may hold, so the replace-set
    // is exactly that row: it inserts a missing one and re-enables an off one.
    await replaceAgentPlugins(agent.slug, [{ id, enabled: true }])
      .then(() => onRepaired())
      .catch((cause: unknown) => setError(errorText(cause)));
    setBusy(false);
  }

  return (
    <Pane
      title={t("moderator.engine.title")}
      description={t("moderator.engine.hint")}
      pad={20}
      gap={16}
    >
      <Stack>
        {engine.phase === "loading" && <Skeleton height={44} />}
        {engine.phase !== "loading" && pluginId === null && (
          <Hint>{t("moderator.engine.nothing_to_grant")}</Hint>
        )}
        {pluginId !== null && (
          <Row gap={16}>
            <Code size={13}>{pluginId}</Code>
            <TextLink href={pluginHref(pluginId)} icon="arrow-right">
              {t("moderator.engine.open_plugin")}
            </TextLink>
            <Status tone={grant === "attached" ? "ok" : "warn"}>
              {t(`moderator.engine.grant.${grant}`)}
            </Status>
          </Row>
        )}
        {pluginId !== null && (grant === "missing" || grant === "disabled") && (
          <Row>
            <Button loading={busy} onClick={() => void repair(pluginId)}>
              {t("moderator.engine.repair")}
            </Button>
            <Hint>{t("moderator.engine.repair_hint")}</Hint>
          </Row>
        )}
        {error && <ErrorBlock what={error} />}
      </Stack>
    </Pane>
  );
}
