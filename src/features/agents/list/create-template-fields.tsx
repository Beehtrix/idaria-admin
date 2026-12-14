"use client";

import { useLocale, useTranslations } from "next-intl";

import { Checkbox, Field, Hint, Select, Stack, Status } from "@/components/ui";
import {
  type AgentTemplatePrefillDto,
  type AgentTemplateSummaryDto,
  isOfferedCapability,
} from "@/lib/core/agent-templates";

import { isForeignTemplate, templatesForLocale } from "./create-flow";

export const BLANK = "__blank";

export function templateKey(template: AgentTemplateSummaryDto): string {
  return `${template.plugin_id}::${template.template_id}`;
}

/** Start from blank or from an agent template of an installed plugin. */
export function TemplateSourceField({
  templates,
  templatesError,
  source,
  selected,
  prefillError,
  disabled,
  onChoose,
}: {
  templates: readonly AgentTemplateSummaryDto[] | undefined;
  templatesError: unknown;
  source: string;
  selected: AgentTemplateSummaryDto | undefined;
  prefillError: unknown;
  disabled: boolean;
  onChoose: (key: string) => void;
}) {
  const t = useTranslations("agents_index");
  const locale = useLocale();
  const hint =
    templatesError !== undefined
      ? t("template.load_error")
      : templates === undefined
        ? t("template.loading")
        : templates.length === 0
          ? t("template.empty")
          : (selected?.short_description ??
            (source === BLANK ? t("template.blank_hint") : undefined));

  return (
    <Field
      label={t("template.source")}
      hint={hint}
      error={
        selected && !selected.blueprint_available
          ? t("template.blueprint_unavailable", {
              blueprint: selected.blueprint,
            })
          : prefillError !== undefined
            ? t("template.prefill_error")
            : undefined
      }
    >
      <Select
        value={source}
        disabled={disabled || !templates || templates.length === 0}
        options={[
          { value: BLANK, label: t("template.blank") },
          ...templatesForLocale(templates ?? [], locale).map((template) => ({
            value: templateKey(template),
            label: template.name,
            description: isForeignTemplate(template, locale)
              ? t("template.in_language", {
                  plugin: template.plugin_name,
                  language: (template.language ?? "").toUpperCase(),
                })
              : template.plugin_name,
          })),
        ]}
        onChange={onChoose}
      />
    </Field>
  );
}

/** What the template suggests; only what the administrator ticks is granted (INV-8). */
export function TemplateCapabilities({
  prefill,
  chosen,
  disabled,
  onToggle,
}: {
  prefill: AgentTemplatePrefillDto;
  chosen: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (pluginId: string) => void;
}) {
  const t = useTranslations("agents_index");
  const suggested = prefill.template.suggested_capabilities;
  return (
    <Stack gap={8}>
      <span className="text-13 font-medium text-meta">
        {t("template.capabilities")}
      </span>
      <Hint>{t("template.capabilities_hint")}</Hint>
      {suggested.length === 0 ? (
        <Hint>{t("template.capabilities_none")}</Hint>
      ) : (
        suggested.map((capability) => (
          <Checkbox
            key={capability.plugin_id}
            label={
              <span className="font-mono text-13">{capability.plugin_id}</span>
            }
            description={
              !capability.installed ? (
                <Status tone="rest">{t("template.not_installed")}</Status>
              ) : !capability.grantable ? (
                <Status tone="rest">{t("template.not_grantable")}</Status>
              ) : undefined
            }
            checked={chosen.has(capability.plugin_id)}
            disabled={disabled || !isOfferedCapability(capability)}
            onChange={() => onToggle(capability.plugin_id)}
          />
        ))
      )}
    </Stack>
  );
}
