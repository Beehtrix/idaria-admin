"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { Hint, InlineNotice, Stack } from "@/components/ui";
import { listStorePlugins } from "@/lib/core/api";
import {
  type EntitySystemOverlap,
  entitySystemOverlaps,
} from "@/lib/core/entity-system-overlap";
import type { Plugin } from "@/lib/core/store-types";
import { useResource } from "@/lib/use-resource";

type Subject = Pick<Plugin, "id" | "permissions_summary">;

/**
 * ADR-0167: the entity systems this plugin declares that an installed plugin
 * already writes. The catalog is read only when the plugin declares any.
 */
export function useEntitySystemOverlaps(subject: Subject): {
  overlaps: EntitySystemOverlap[];
  unavailable: boolean;
} {
  const declares =
    (subject.permissions_summary.graph_entity_systems ?? []).length > 0;
  const catalog = useResource(
    () =>
      declares
        ? listStorePlugins().then((response) => response.items)
        : Promise.resolve([] as Plugin[]),
    [subject.id, declares],
  );
  const overlaps = useMemo(
    () => entitySystemOverlaps(subject, catalog.data ?? []),
    [subject, catalog.data],
  );
  return {
    overlaps,
    unavailable: declares && catalog.error !== undefined && !catalog.data,
  };
}

/**
 * Nothing in the kernel ties a system to one plugin, so this is the
 * admin's only chance to notice before two plugins write the same nodes.
 */
export function EntitySystemOverlapNotice({
  overlaps,
  unavailable = false,
}: {
  overlaps: readonly EntitySystemOverlap[];
  unavailable?: boolean;
}) {
  const t = useTranslations("plugins");
  if (unavailable) return <Hint>{t("entity_overlap.unavailable")}</Hint>;
  if (overlaps.length === 0) return null;
  return (
    <InlineNotice tone="warn" title={t("entity_overlap.title")}>
      <Stack gap={4}>
        {overlaps.map((overlap) => (
          <span key={overlap.system}>
            {t("entity_overlap.line", {
              system: overlap.system,
              plugins: overlap.pluginNames.join(", "),
            })}
          </span>
        ))}
        <span>{t("entity_overlap.body")}</span>
      </Stack>
    </InlineNotice>
  );
}
