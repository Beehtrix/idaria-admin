import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";

import { PluginDetailScreen } from "@/features/plugins/plugin-detail-screen";
import { decodePluginIdSegment } from "@/lib/core/plugin-id";
import { storePluginMissing } from "@/lib/middleware-presence";

type Params = Promise<{ id: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { id } = await params;
  const t = await getTranslations("plugins");
  return { title: decodePluginIdSegment(id) ?? t("title.list") };
}

export default async function PluginDetailPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Promise<Record<"connected" | "reason", string | undefined>>;
}) {
  const { id } = await params;
  const pluginId = decodePluginIdSegment(id);
  if (!pluginId) notFound();
  // Before anything streams, so an unknown plugin answers 404 (ADR 0160).
  if (await storePluginMissing(pluginId)) notFound();
  const { connected, reason } = await searchParams;
  return (
    <PluginDetailScreen
      pluginId={pluginId}
      connected={connected}
      reason={reason}
    />
  );
}
