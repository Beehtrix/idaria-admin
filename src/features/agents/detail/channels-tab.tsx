"use client";

import { Stack } from "@/components/ui";
import { useHasCapability } from "@/lib/admin-capabilities-context";

import { ConnectTeamsCard } from "../../shared/connect-teams-card";
import { BotsPane } from "./bots-pane";
import { TeamsTab } from "./teams-tab";

/**
 * The agent's own identities: Teams, and its own bots on other channels.
 * ADR 0398 — the Teams part needs the Microsoft 365 connector; the own bots
 * of other channels stay. Without it, ADR 0412 points to the plugins instead.
 */
export function ChannelsTab({ slug }: { slug: string }) {
  const teams = useHasCapability("teamsProvisioner");
  return (
    <Stack gap={24}>
      {teams ? <TeamsTab slug={slug} /> : <ConnectTeamsCard />}
      <BotsPane slug={slug} />
    </Stack>
  );
}
