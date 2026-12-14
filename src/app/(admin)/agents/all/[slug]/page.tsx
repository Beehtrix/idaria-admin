import { notFound } from "next/navigation";

import { AgentDetail } from "@/features/agents/detail/agent-detail";
import { parseDetailTab } from "@/features/agents/detail/detail-tabs";
import { middlewareReportsMissing } from "@/lib/middleware-presence";

export default async function AgentPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const slug = decodeURIComponent((await params).slug);
  const { tab } = await searchParams;
  // Before anything streams, so an unknown slug answers 404 (ADR 0160).
  const missing = await middlewareReportsMissing(
    `/v1/admin/agents/${encodeURIComponent(slug)}/graph`,
    ["agent_not_found"],
  );
  if (missing) notFound();
  return <AgentDetail slug={slug} initialTab={parseDetailTab(tab)} />;
}
