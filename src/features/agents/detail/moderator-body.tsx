"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import { Hint, Pane, Stack } from "@/components/ui";
import type { AdminAgentDto } from "@/lib/core/agents";

import { ChannelsTab } from "./channels-tab";
import type { DetailTab } from "./detail-tabs";
import { IdentityTab } from "./identity-tab";
import { ModelTab } from "./model-tab";
import { ModeratorEngineTab } from "./moderator-engine-tab";
import { ModeratorModerationTab } from "./moderator-moderation-tab";
import {
  EngineNotice,
  ModeratorReadiness,
  useModerationEngine,
  useModeratorTeams,
} from "./moderator-readiness";

/**
 * #2066 — the page of one moderator (spec 2043 §2, §7, ADR 0023). It keeps
 * what makes an agent a virtual employee (identity, model, channels) and has
 * no tab for what the kernel refuses; one line says why. The engine is the
 * one grant it holds.
 */
export function ModeratorBody({
  agent,
  tab,
  tabBar,
  onOpenTab,
  reloadAgent,
}: {
  agent: AdminAgentDto;
  tab: DetailTab;
  tabBar: ReactNode;
  onOpenTab: (tab: DetailTab) => void;
  reloadAgent: () => Promise<void>;
}) {
  const t = useTranslations("agent_detail");
  const [engineRevision, setEngineRevision] = useState(0);
  const engine = useModerationEngine(engineRevision);
  const teams = useModeratorTeams(agent.slug);

  return (
    <>
      <Pane title={t("moderator.kind")} pad={18} gap={10}>
        <Stack gap={10}>
          <ModeratorReadiness
            agent={agent}
            teams={teams}
            engine={engine}
            onOpenTab={onOpenTab}
          />
          <Hint>{t("moderator.omitted_note")}</Hint>
        </Stack>
      </Pane>
      <EngineNotice engine={engine} />
      {tabBar}
      {tab === "identity" && <IdentityTab slug={agent.slug} moderator />}
      {tab === "model" && <ModelTab slug={agent.slug} moderator />}
      {tab === "teams" && <ChannelsTab slug={agent.slug} />}
      {tab === "engine" && (
        <ModeratorEngineTab
          agent={agent}
          engine={engine}
          onRepaired={async () => {
            setEngineRevision((current) => current + 1);
            await reloadAgent();
          }}
        />
      )}
      {tab === "moderation" && <ModeratorModerationTab slug={agent.slug} />}
    </>
  );
}
