import type { HealthSnapshot } from "@/app/bot-health/route";
import { ApiError } from "@/lib/core/api";

import { toLogin } from "../shared/to-login";

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`/bot-api${path}`, {
    headers: { accept: "application/json" },
    cache: "no-store",
    credentials: "include",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    toLogin(res.status);
    throw new ApiError(res.status, `GET ${path} failed: ${res.status}`, text);
  }
  return (await res.json()) as T;
}

/** Never rejects: an unreachable middleware is a result, not an error. */
export async function getHealthSnapshot(): Promise<HealthSnapshot> {
  return fetch("/bot-health", {
    headers: { accept: "application/json" },
    cache: "no-store",
    credentials: "include",
  })
    .then((res) => res.json() as Promise<HealthSnapshot>)
    .catch(() => ({ health: { reachable: false }, instanceName: null }));
}

export type UsageTotals = {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
  referenceCostUsd: number;
  subscriptionCalls: number;
  cacheHitRatio: number;
  unpricedCalls?: number;
  unpricedModels?: string[];
  /** Net USD prompt caching saved on metered calls; absent from an older middleware. */
  cacheSavingsUsd?: number;
};

export type UsageByKey = {
  key: string;
  calls: number;
  costUsd: number;
  referenceCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  group?: "builder" | "other";
  members?: number;
  unpricedCalls?: number;
  /** Net cache saving of this model's metered calls; "by model" rows only. */
  cacheSavingsUsd?: number;
};

export type UsageBucket = { bucket: string; costUsd: number; calls: number };

/** The ECB rate the middleware converts with; `date` is its publication day. */
export type FxRate = { eurPerUsd: number; date: string; source: "ECB" };

export type UsageDashboard = {
  totals: UsageTotals;
  byModel: UsageByKey[];
  bySource: UsageByKey[];
  timeSeries: UsageBucket[];
  /** Absent from an older middleware, null when no rate could be fetched. */
  fx?: FxRate | null;
};

export type UsageBucketSize = "hour" | "day";

export async function getUsageDashboard(query: {
  bucket: UsageBucketSize;
  since?: string;
  tz?: string;
}): Promise<UsageDashboard> {
  const params = new URLSearchParams({ bucket: query.bucket });
  if (query.tz) params.set("tz", query.tz);
  if (query.since) params.set("since", query.since);
  return getJson<UsageDashboard>(`/usage/dashboard?${params.toString()}`);
}

export type DomainPlugin = {
  id: string;
  name: string;
  kind: string;
  domain: string;
  version: string;
  installState: string;
};

export type DomainBucket = {
  domain: string;
  isFallback: boolean;
  plugins: DomainPlugin[];
};

export type DomainsResponse = {
  totals: { plugins: number; domains: number; fallbackDomains: number };
  buckets: DomainBucket[];
};

export async function getDomains(): Promise<DomainsResponse> {
  return getJson<DomainsResponse>("/admin/domains");
}
