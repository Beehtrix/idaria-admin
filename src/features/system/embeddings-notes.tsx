"use client";

import { useTranslations } from "next-intl";

import { Code, Hint, Stack, TextLink } from "@/components/ui";
import type {
  EmbeddingDedupThresholdProvenance,
  EmbeddingDedupThresholdResult,
  InstallableEmbeddingProvider,
} from "@/lib/core/api";

/**
 * What a reactivation or switch did about the knowledge graph's dedup
 * threshold. Says nothing for outcomes that changed nothing worth saying.
 */
export function dedupResultKey(
  result: EmbeddingDedupThresholdResult | null | undefined,
): "dedup.applied" | "dedup.kept" | "dedup.cleared" | null {
  if (!result) return null;
  if (result.reason === "applied") return "dedup.applied";
  if (result.reason === "admin-set" && result.value !== null) {
    return "dedup.kept";
  }
  if (result.reason === "cleared") return "dedup.cleared";
  return null;
}

export function DedupThresholdResult({
  result,
}: {
  result: EmbeddingDedupThresholdResult | null | undefined;
}) {
  const t = useTranslations("system_embeddings");
  const key = dedupResultKey(result);
  if (!result || key === null) return null;
  return (
    <>
      {t(key, {
        value: result.value ?? 0,
        current: result.previous ?? "",
        recommended: result.value ?? 0,
        previous: result.previous ?? "",
      })}
    </>
  );
}

/** Where the dedup threshold in force came from; one line of the state pane. */
export function DedupThresholdProvenanceLine({
  provenance,
}: {
  provenance: EmbeddingDedupThresholdProvenance | null | undefined;
}) {
  const t = useTranslations("system_embeddings");
  if (!provenance) return null;
  const value = provenance.value ?? "";
  const text =
    provenance.source === "recommended"
      ? t("dedup.provenance_recommended", {
          value,
          provider: provenance.recommendedBy ?? "",
        })
      : provenance.source === "admin"
        ? t("dedup.provenance_admin", { value })
        : t("dedup.provenance_default");
  return <Hint>{text}</Hint>;
}

/**
 * Store providers that are not installed. The switch lists installed ones only
 * and the store refuses a second active one, so name them and the order.
 */
export function InstallableProviders({
  providers,
  activeProviderId,
}: {
  providers: readonly InstallableEmbeddingProvider[] | undefined;
  activeProviderId: string | null;
}) {
  const t = useTranslations("system_embeddings");
  if (!providers || providers.length === 0) return null;
  return (
    <Stack gap={8}>
      <Hint>
        {activeProviderId === null
          ? t("installable.intro_no_active")
          : t("installable.intro", { active: activeProviderId })}
      </Hint>
      {providers.map((provider) => (
        <div key={provider.pluginId} className="flex flex-wrap gap-8">
          <TextLink
            href={`/capabilities/plugins/${encodeURIComponent(provider.pluginId)}`}
          >
            {provider.label}
          </TextLink>
          <Code size={12} color="meta">
            {provider.pluginId}
          </Code>
          {provider.keyless && <Hint>{t("installable.keyless")}</Hint>}
        </div>
      ))}
    </Stack>
  );
}
