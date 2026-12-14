"use client";

import { getMcpServerSummary, listAdminAgents } from "@/lib/core/agents";
import {
  getCliBackends,
  getEmbeddingProviderStatus,
  getLastTurn,
  getPrivacyPosture,
  getProviders,
  getVaultStatus,
  listStorePlugins,
} from "@/lib/core/api";
import {
  classifyRuntimeRejection,
  isDatabaseUnavailable,
  type RuntimeReadiness,
} from "@/lib/core/runtime-readiness";
import { useResource } from "@/lib/use-resource";

import { getHealthSnapshot } from "../system/api";

/** Every source loads and fails on its own. Fresh on each visit, no polling. */
export function useDashboardData() {
  const health = useResource(async () => {
    const snapshot = await getHealthSnapshot()
      .then((value) => value)
      .catch(() => null);
    return {
      health: snapshot?.health ?? { reachable: false as const },
      instanceName: snapshot?.instanceName ?? null,
      fetchedAt: Date.now(),
    };
  });
  const vault = useResource(() => getVaultStatus());
  const privacy = useResource(() => getPrivacyPosture());
  const providers = useResource(() => getProviders());
  const plugins = useResource(() => listStorePlugins());
  const agents = useResource(() => listAdminAgents());
  const mcp = useResource(() => getMcpServerSummary());
  const cli = useResource(() => getCliBackends());
  const embeddings = useResource(() => getEmbeddingProviderStatus());
  const lastTurn = useResource(() => getLastTurn());

  const failures = [
    vault,
    privacy,
    providers,
    plugins,
    agents,
    mcp,
    cli,
    embeddings,
    lastTurn,
  ].map((source) => source.error);

  const runtime: RuntimeReadiness | undefined = agents.loading
    ? undefined
    : agents.error === undefined
      ? "up"
      : classifyRuntimeRejection(agents.error);

  return {
    health,
    vault,
    privacy,
    providers,
    plugins,
    agents,
    mcp,
    cli,
    embeddings,
    lastTurn,
    runtime,
    databaseUnavailable: failures.some(isDatabaseUnavailable),
  };
}

export type DashboardData = ReturnType<typeof useDashboardData>;
