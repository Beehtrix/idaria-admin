"use client";

import { useTranslations } from "next-intl";

import { Select } from "@/components/ui";
import type { BuilderModelInfo } from "@/lib/core/builder-types";

import { isStaleModel } from "./model-routing-logic";

const DEFAULT = "__default";

/**
 * A model from the installed providers. A stored value no provider serves any
 * more stays visible (and not selectable), so the administrator sees what is set
 * instead of the field snapping to another model.
 */
export function ModelSelect({
  value,
  models,
  defaultLabel,
  disabled,
  label,
  onChange,
}: {
  value: string;
  models: readonly BuilderModelInfo[];
  defaultLabel: string;
  disabled: boolean;
  label: string;
  onChange: (next: string) => void;
}) {
  const t = useTranslations("agent_detail");
  const stale = isStaleModel(value, models);
  return (
    <Select
      searchable
      aria-label={label}
      disabled={disabled}
      value={value === "" ? DEFAULT : value}
      options={[
        { value: DEFAULT, label: defaultLabel },
        ...models.map((model) => ({
          value: model.id,
          label: model.label,
          description: model.id,
        })),
        ...(stale
          ? [
              {
                value,
                label: t("model.stale", { model: value }),
                disabled: true,
              },
            ]
          : []),
      ]}
      onChange={(next) => onChange(next === DEFAULT ? "" : next)}
    />
  );
}
