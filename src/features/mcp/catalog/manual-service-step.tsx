"use client";

import { useTranslations } from "next-intl";

import { Field, Hint, InlineNotice, Stack, TextInput } from "@/components/ui";

import { McpError } from "../mcp-error";

export type ManualServer = { name: string; endpoint: string };

/** Absolute http(s) address; the catalog path never takes placeholders. */
export function isManualEndpoint(raw: string): boolean {
  try {
    const { protocol } = new URL(raw.trim());
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Step „Dienst“ without a catalog entry (B2): the administrator names the server
 * and its address, prefilled from the plugin that needs it. Plain words on
 * what the catalog would have added and what is missing now.
 */
export function ManualServiceStep({
  value,
  onChange,
  pluginName,
  lookupError,
  existingName,
}: {
  value: ManualServer;
  onChange: (next: ManualServer) => void;
  /** The plugin the prefill came from, when one declares the service. */
  pluginName?: string;
  /** The plugin list did not answer, so nothing could be prefilled. */
  lookupError?: unknown;
  /** A connected server already has this address; it is reused. */
  existingName?: string;
}) {
  const t = useTranslations("mcp");
  const endpoint = value.endpoint.trim();
  const invalid = endpoint !== "" && !isManualEndpoint(endpoint);
  return (
    <Stack gap={16}>
      <InlineNotice tone="warn" title={t("catalog.manual_notice_title")}>
        {t("catalog.manual_notice_body")}
      </InlineNotice>
      {lookupError !== undefined && (
        <McpError
          error={lookupError}
          what={t("catalog.manual_lookup_failed")}
          todo={t("catalog.manual_lookup_failed_next")}
        />
      )}
      <Field label={t("field.name")} required>
        <TextInput
          value={value.name}
          onChange={(event) => onChange({ ...value, name: event.target.value })}
        />
      </Field>
      <Field
        label={t("catalog.manual_address")}
        required
        hint={
          pluginName
            ? t("catalog.manual_address_from_plugin", { plugin: pluginName })
            : undefined
        }
        error={invalid ? t("catalog.manual_address_invalid") : undefined}
      >
        <TextInput
          mono
          invalid={invalid}
          value={value.endpoint}
          placeholder="https://"
          onChange={(event) =>
            onChange({ ...value, endpoint: event.target.value })
          }
        />
      </Field>
      {existingName && (
        <Hint>{t("catalog.manual_existing", { name: existingName })}</Hint>
      )}
      <Hint>{t("catalog.manual_next")}</Hint>
    </Stack>
  );
}
