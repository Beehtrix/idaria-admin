"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  AxisMeter,
  AxisSlider,
  Divider,
  Field,
  Hint,
  Pane,
  Select,
  Stack,
  Status,
  TextArea,
  TextLink,
} from "@/components/ui";
import type { PersonalityBaselineDto } from "@/lib/core/agent-identity";
import type { QualityConfig } from "@/lib/core/builder-types";
import {
  applyCulturePreset,
  CULTURE_PRESETS,
  diffCulturePreset,
} from "@/lib/core/culture-presets";
import {
  clampModeratorAxes,
  clampModeratorAxis,
  moderatorAxisBound,
  moderatorAxisDisplayValue,
} from "@/lib/core/moderators";
import {
  detectPersonalityConflicts,
  type PersonalityConflictWarning,
} from "@/lib/core/personality-conflicts";
import {
  getPersonalityTemplate,
  PERSONALITY_TEMPLATES,
} from "@/lib/core/personality-templates";
import {
  ALL_PERSONALITY_AXES,
  CORE_PERSONALITY_AXES,
  EXTENDED_PERSONALITY_AXES,
  PERSONALITY_AXIS_NEUTRAL,
  PERSONALITY_CUSTOM_NOTES_MAX_LENGTH,
  type PersonalityAxisKey,
  type PersonalityConfig,
} from "@/lib/core/personality-types";

import { snakeKey } from "../shared/use-error-text";

const NO_TEMPLATE = "__none";

export const INSTRUCTIONS_MAX = 20000;

/**
 * ADR 0217: a slider is a target level; an unset axis sits where the model
 * family sits by itself (`personality_baseline`), else at the scale middle.
 */
export function axisValue(
  personality: PersonalityConfig,
  axis: PersonalityAxisKey,
  bounded = false,
  baseline?: PersonalityBaselineDto | null,
) {
  const value =
    personality.axes?.[axis] ??
    baseline?.axes[axis] ??
    PERSONALITY_AXIS_NEUTRAL;
  return bounded ? moderatorAxisDisplayValue(axis, value) : value;
}

/** Server findings of a refused moderator save, already localized. */
export type CharacterIssues = {
  axes: Partial<Record<PersonalityAxisKey, string>>;
  instructions?: string;
  notes?: string;
};

/** Axes a rule touches; the hard rule wins for the flag. */
export function usePersonalityConflicts(
  quality: QualityConfig,
  personality: PersonalityConfig,
) {
  return useMemo(() => {
    const warnings = detectPersonalityConflicts(quality, personality);
    const byAxis = new Map<PersonalityAxisKey, PersonalityConflictWarning>();
    for (const warning of warnings) {
      for (const axis of warning.axes) {
        if (!axis.startsWith("personality.")) continue;
        const key = axis.slice("personality.".length) as PersonalityAxisKey;
        const known = byAxis.get(key);
        if (!known || warning.severity === "hard") byAxis.set(key, warning);
      }
    }
    return { warnings, byAxis };
  }, [quality, personality]);
}

function Axis({
  axis,
  personality,
  baseline,
  disabled,
  conflict,
  bounded,
  error,
  onChange,
}: {
  axis: PersonalityAxisKey;
  personality: PersonalityConfig;
  baseline?: PersonalityBaselineDto | null;
  disabled: boolean;
  conflict: boolean;
  bounded: boolean;
  error?: string;
  onChange: (axis: PersonalityAxisKey, value: number) => void;
}) {
  const t = useTranslations("agents");
  const tDetail = useTranslations("agent_detail");
  const bound = bounded ? moderatorAxisBound(axis) : null;
  const flag = error ? (
    <Status tone="down" size={12}>
      {error}
    </Status>
  ) : conflict ? (
    <Status tone="warn" size={12}>
      {t("character.conflict")}
    </Status>
  ) : bound ? (
    <span className="text-12 text-meta tabular-nums">
      {tDetail("moderator.bounds.range", { min: bound.min, max: bound.max })}
    </span>
  ) : undefined;
  return (
    <div id={`axis-${axis}`} title={t(`personality.axes.${axis}.description`)}>
      <AxisSlider
        label={t(`axis.${axis}.label`)}
        low={t(`axis.${axis}.low`)}
        high={t(`axis.${axis}.high`)}
        value={axisValue(personality, axis, bounded, baseline)}
        // The fill starts at the model's own level: only that distance is
        // written into the prompt.
        origin={baseline?.axes[axis] ?? PERSONALITY_AXIS_NEUTRAL}
        disabled={disabled}
        warn={conflict || error !== undefined}
        flag={flag}
        onChange={(value) =>
          onChange(axis, bounded ? clampModeratorAxis(axis, value) : value)
        }
      />
    </div>
  );
}

export function CharacterEditor({
  personality,
  instructions,
  disabled,
  byAxis,
  moderator = false,
  issues,
  baseline,
  onPersonality: emitPersonality,
  onInstructions,
}: {
  personality: PersonalityConfig;
  /** ADR 0217 — the natural level of the agent's model family. */
  baseline?: PersonalityBaselineDto | null;
  instructions: string;
  disabled: boolean;
  byAxis: ReadonlyMap<PersonalityAxisKey, PersonalityConflictWarning>;
  /** #2066 — keep every axis inside the neutrality contract's bounds. */
  moderator?: boolean;
  issues?: CharacterIssues;
  onPersonality: (next: PersonalityConfig) => void;
  onInstructions: (next: string) => void;
}) {
  const t = useTranslations("agents");
  const tDetail = useTranslations("agent_detail");
  const [culture, setCulture] = useState("");
  const [fineOpen, setFineOpen] = useState(false);

  // Blueprints and culture presets move many axes at once; a moderator gets
  // the result pulled into its bounds rather than a save that is refused.
  function onPersonality(next: PersonalityConfig) {
    emitPersonality(
      moderator ? { ...next, axes: clampModeratorAxes(next.axes) } : next,
    );
  }

  const templateLabel = (id: string) =>
    t(
      `personality.gallery.templates.${snakeKey(id.replaceAll("-", "_"))}.label`,
    );

  function setAxis(axis: PersonalityAxisKey, value: number) {
    onPersonality({
      ...personality,
      axes: { ...(personality.axes ?? {}), [axis]: value },
    });
  }

  function chooseTemplate(id: string) {
    if (id === NO_TEMPLATE) {
      // Detaching keeps every value: only the label goes away.
      const next = { ...personality };
      delete next.template;
      onPersonality(next);
      return;
    }
    const template = getPersonalityTemplate(id);
    if (!template) return;
    onPersonality({
      ...personality,
      template: id,
      axes: { ...template.axes, ...(personality.axes ?? {}) },
    });
  }

  const diff = culture ? diffCulturePreset(personality.axes, culture) : [];

  return (
    <>
      <Pane
        title={t("character.title")}
        description={t("character.description")}
        pad={20}
        gap={16}
      >
        <Stack>
          {moderator && <Hint>{tDetail("moderator.bounds.note")}</Hint>}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-16">
            <Field
              label={t("character.template")}
              hint={
                personality.template
                  ? t("character.template_hint")
                  : t("identity.personality.template.none")
              }
            >
              <Select
                value={personality.template ?? NO_TEMPLATE}
                disabled={disabled}
                options={[
                  { value: NO_TEMPLATE, label: t("character.template_none") },
                  ...PERSONALITY_TEMPLATES.map((template) => ({
                    value: template.id,
                    label: templateLabel(template.id),
                    description: t(
                      `personality.gallery.templates.${template.id.replaceAll("-", "_")}.description`,
                    ),
                  })),
                ]}
                onChange={chooseTemplate}
              />
            </Field>
            <Field
              label={t("character.culture")}
              hint={
                !culture
                  ? t("identity.personality.culture.hint")
                  : diff.length === 0
                    ? t("personality.culture.no_change")
                    : t("character.culture_shift", {
                        count: diff.length,
                        axes: diff
                          .map((entry) => t(`axis.${entry.axis}.label`))
                          .join(", "),
                      })
              }
              aside={
                culture && diff.length > 0 ? (
                  <TextLink
                    disabled={disabled}
                    onClick={() =>
                      onPersonality({
                        ...personality,
                        axes: applyCulturePreset(personality.axes, culture),
                      })
                    }
                  >
                    {t("personality.culture.apply")}
                  </TextLink>
                ) : undefined
              }
            >
              <Select
                value={culture}
                disabled={disabled}
                placeholder={t("character.culture_none")}
                options={CULTURE_PRESETS.map((preset) => ({
                  value: preset.id,
                  label: t(
                    `personality.culture.presets.${preset.id.replaceAll("-", "_")}.label`,
                  ),
                  description: t(
                    `personality.culture.presets.${preset.id.replaceAll("-", "_")}.description`,
                  ),
                }))}
                onChange={setCulture}
              />
            </Field>
          </div>
          <Divider />
          {baseline && (
            <Hint>
              {t("character.baseline_hint", { family: baseline.family })}
            </Hint>
          )}
          <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-26">
            {CORE_PERSONALITY_AXES.map((axis) => (
              <Axis
                key={axis}
                axis={axis}
                personality={personality}
                baseline={baseline}
                disabled={disabled}
                conflict={byAxis.has(axis)}
                bounded={moderator}
                error={issues?.axes[axis]}
                onChange={setAxis}
              />
            ))}
          </div>
          <Divider />
          <details
            open={fineOpen}
            onToggle={(event) => setFineOpen(event.currentTarget.open)}
          >
            <summary className="cursor-pointer text-14 text-ink">
              {t("character.fine_tuning")}{" "}
              <span className="text-meta">
                {EXTENDED_PERSONALITY_AXES.map((axis) =>
                  t(`axis.${axis}.label`),
                ).join(", ")}
              </span>
            </summary>
            <div className="mt-16 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-26">
              {EXTENDED_PERSONALITY_AXES.map((axis) => (
                <Axis
                  key={axis}
                  axis={axis}
                  personality={personality}
                  baseline={baseline}
                  disabled={disabled}
                  conflict={byAxis.has(axis)}
                  bounded={moderator}
                  error={issues?.axes[axis]}
                  onChange={setAxis}
                />
              ))}
            </div>
          </details>
        </Stack>
      </Pane>
      <Pane pad={20} gap={16}>
        <Stack>
          <Field
            label={t("character.instructions")}
            hint={
              moderator
                ? tDetail("moderator.identity.instructions_hint")
                : t("character.instructions_hint")
            }
            error={issues?.instructions}
            aside={
              <span className="text-12 text-meta tabular-nums">
                {t("label.counter", {
                  used: instructions.length,
                  max: INSTRUCTIONS_MAX,
                })}
              </span>
            }
          >
            <TextArea
              rows={4}
              maxLength={INSTRUCTIONS_MAX}
              disabled={disabled}
              value={instructions}
              onChange={(event) => onInstructions(event.target.value)}
            />
          </Field>
          <Field
            label={t("character.notes")}
            hint={t("character.notes_hint")}
            error={issues?.notes}
            aside={
              <span className="text-12 text-meta tabular-nums">
                {t("label.counter", {
                  used: (personality.custom_notes ?? "").length,
                  max: PERSONALITY_CUSTOM_NOTES_MAX_LENGTH,
                })}
              </span>
            }
          >
            <TextArea
              rows={2}
              maxLength={PERSONALITY_CUSTOM_NOTES_MAX_LENGTH}
              disabled={disabled}
              value={personality.custom_notes ?? ""}
              onChange={(event) => {
                const next = { ...personality };
                if (event.target.value) next.custom_notes = event.target.value;
                else delete next.custom_notes;
                onPersonality(next);
              }}
            />
          </Field>
        </Stack>
      </Pane>
    </>
  );
}

/** All twelve values; choosing one jumps to its slider. */
export function PersonalityOverview({
  personality,
  byAxis,
  moderator = false,
  baseline,
}: {
  moderator?: boolean;
  baseline?: PersonalityBaselineDto | null;
  personality: PersonalityConfig;
  byAxis: ReadonlyMap<PersonalityAxisKey, PersonalityConflictWarning>;
}) {
  const t = useTranslations("agents");

  function jump(axis: PersonalityAxisKey) {
    const target = document.getElementById(`axis-${axis}`);
    const details = target?.closest("details");
    if (details) details.open = true;
    target?.scrollIntoView({ block: "center" });
    target?.querySelector<HTMLElement>('[role="slider"]')?.focus();
  }

  return (
    <Pane
      title={t("character.overview")}
      description={t("character.overview_hint")}
      pad={20}
      gap={16}
    >
      <div className="flex min-w-0 flex-col gap-9">
        {ALL_PERSONALITY_AXES.map((axis) => (
          <button
            key={axis}
            type="button"
            className="block w-full cursor-pointer border-0 bg-transparent p-0 text-left"
            onClick={() => jump(axis)}
          >
            <AxisMeter
              label={t(`axis.${axis}.short`)}
              value={axisValue(personality, axis, moderator, baseline)}
              warn={byAxis.has(axis)}
            />
          </button>
        ))}
      </div>
    </Pane>
  );
}
