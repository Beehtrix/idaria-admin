"use client";

import { useTranslations } from "next-intl";

import { InlineNotice, Stack } from "@/components/ui";
import { isLegacyKind, type PluginKind } from "@/lib/core/store-types";

/**
 * Spec 2042 §5.10: the kernel accepts no new version of a plugin of the
 * retired kind `agent`, and does not load a package whose manifest declares a
 * kind that is gone (`retiredKind`, ADR 0458 in the core). Says so on the
 * plugin's page, with what to do. Nothing for any other plugin.
 */
export function LegacyKindNotice({
  kind,
  retiredKind,
}: {
  kind: PluginKind;
  retiredKind?: string | undefined;
}) {
  const t = useTranslations("plugins");
  if (retiredKind) {
    return (
      <InlineNotice tone="warn" title={t("legacy_kind.title")}>
        <Stack gap={4}>
          <span>{t("legacy_kind.retired_what", { kind: retiredKind })}</span>
          <span>{t("legacy_kind.retired_next")}</span>
        </Stack>
      </InlineNotice>
    );
  }
  if (!isLegacyKind(kind)) return null;
  return (
    <InlineNotice tone="warn" title={t("legacy_kind.title")}>
      <Stack gap={4}>
        <span>{t("legacy_kind.agent_what")}</span>
        <span>{t("legacy_kind.agent_next")}</span>
      </Stack>
    </InlineNotice>
  );
}
