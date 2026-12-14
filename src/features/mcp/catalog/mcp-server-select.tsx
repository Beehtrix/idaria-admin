"use client";

import { useTranslations } from "next-intl";

import { Hint, Select, Skeleton, Stack, TextLink } from "@/components/ui";
import { listMcpServers } from "@/lib/core/agent-builder";
import { useResource } from "@/lib/use-resource";

import { McpError } from "../mcp-error";
import type { CatalogServer } from "./catalog-api";
import {
  fieldCatalogId,
  serversForField,
  type SettingField,
} from "./plugin-setting";

/** Where the wizard for a catalog entry opens. */
export function catalogWizardHref(catalogId: string, step?: "auth"): string {
  const query = new URLSearchParams({ connect: catalogId });
  if (step) query.set("step", step);
  return `/capabilities/mcp?${query.toString()}`;
}

/**
 * ADR 0418 — setting type `mcp_server`: a choice among the connected servers
 * of the field's catalog entry. No typed ids.
 */
export function McpServerSelect({
  field,
  label,
  value,
  disabled,
  onChange,
}: {
  field: SettingField;
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (serverId: string) => void;
}) {
  const t = useTranslations("mcp");
  const servers = useResource(() => listMcpServers(), []);
  const catalogId = fieldCatalogId(field);
  if (servers.loading && !servers.data) return <Skeleton height={36} />;
  if (!servers.data) {
    return (
      <McpError error={servers.error} onRetry={() => void servers.reload()} />
    );
  }
  const options = serversForField(
    field,
    servers.data.servers as CatalogServer[],
  );
  const stale = value !== "" && !options.some((server) => server.id === value);
  return (
    <Stack gap={6}>
      <Select
        aria-label={label}
        value={value}
        disabled={disabled || options.length === 0}
        invalid={stale}
        placeholder={t("catalog.setting_pick")}
        options={options.map((server) => ({
          value: server.id,
          label: server.name,
          description: server.endpoint ?? undefined,
        }))}
        onChange={onChange}
      />
      {stale && <Hint>{t("catalog.setting_stale")}</Hint>}
      {options.length === 0 && !catalogId && (
        <Hint>
          {t("catalog.setting_none_any")}{" "}
          <TextLink href="/capabilities/mcp">
            {t("catalog.setting_connect")}
          </TextLink>
        </Hint>
      )}
      {options.length === 0 && catalogId && (
        <Hint>
          {t("catalog.setting_none")}{" "}
          <TextLink href={catalogWizardHref(catalogId)}>
            {t("catalog.setting_connect")}
          </TextLink>
        </Hint>
      )}
    </Stack>
  );
}
