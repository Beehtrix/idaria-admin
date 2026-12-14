"use client";

import { useTranslations } from "next-intl";
import { useRef } from "react";

import {
  Button,
  Checkbox,
  ErrorBlock,
  Field,
  Hint,
  InheritedValue,
  InlineNotice,
  Monogram,
  Pane,
  Pre,
  Row,
  Segmented,
  Select,
  Stack,
  TextArea,
  TextInput,
} from "@/components/ui";
import { useHasCapability } from "@/lib/admin-capabilities-context";
import {
  type AgentIdentityDto,
  ANSWER_VERBOSITY_LEVELS,
  AVATAR_ACCEPT,
  avatarPreviewUrl,
} from "@/lib/core/agent-identity";
import {
  BOUNDARY_PRESETS,
  type BoundaryCategory,
  findUnknownBoundaryPresets,
} from "@/lib/core/boundary-presets";
import type { QualityConfig, SycophancyLevel } from "@/lib/core/builder-types";
import { MODERATOR_DEFAULT_SYCOPHANCY } from "@/lib/core/moderators";

import { snakeKey } from "../shared/use-error-text";
import { avatarHintKey } from "./avatar-hint";

export type ProfileForm = {
  display_name: string;
  short_description: string;
  long_description: string;
  accent_color: string;
  verbosity: string;
};

const INHERIT = "__inherit";
const CATEGORIES: readonly BoundaryCategory[] = [
  "data",
  "scope",
  "authority",
  "communication",
];
const SYCOPHANCY: readonly SycophancyLevel[] = ["off", "low", "medium", "high"];
/** The segment for a guard level nobody set. */
const UNSET = "unset";

export const COLOR = /^#[0-9a-fA-F]{6}$/;

function Counter({ used, max }: { used: number; max: number }) {
  const t = useTranslations("agents");
  return (
    <span className="text-12 text-meta tabular-nums">
      {t("label.counter", { used, max })}
    </span>
  );
}

export function ProfileEditor({
  dto,
  form,
  disabled,
  avatarBusy,
  avatarError,
  onForm,
  onUpload,
  onRemoveAvatar,
}: {
  dto: AgentIdentityDto;
  form: ProfileForm;
  disabled: boolean;
  avatarBusy: boolean;
  avatarError: string | null;
  onForm: (change: Partial<ProfileForm>) => void;
  onUpload: (file: File) => void;
  onRemoveAvatar: () => void;
}) {
  const t = useTranslations("agents");
  const teamsIdentity = useHasCapability("teamsProvisioner");
  const input = useRef<HTMLInputElement>(null);
  const preview = avatarPreviewUrl(dto.identity);
  const name = dto.resolved.display_name;
  const colorInvalid =
    form.accent_color.trim() !== "" && !COLOR.test(form.accent_color.trim());

  return (
    <Pane title={t("profile.title")} pad={20} gap={16}>
      <Stack gap={16}>
        <Stack gap={8}>
          <Row gap={12}>
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element -- proxied, cache-busted middleware image
              <img
                src={preview}
                alt={t("identity.avatar_alt", { name })}
                width={52}
                height={52}
                className="block h-52 w-52 rounded-control border border-line object-cover"
              />
            ) : (
              <Monogram size={52}>{name.slice(0, 2).toUpperCase()}</Monogram>
            )}
            <input
              ref={input}
              type="file"
              accept={AVATAR_ACCEPT}
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onUpload(file);
                event.target.value = "";
              }}
            />
            <Button
              size={32}
              icon="upload"
              disabled={disabled}
              loading={avatarBusy}
              onClick={() => input.current?.click()}
            >
              {t("identity.avatar_upload")}
            </Button>
            {preview && (
              <Button
                size={32}
                variant="ghost"
                disabled={disabled || avatarBusy}
                onClick={onRemoveAvatar}
              >
                {t("identity.avatar_remove")}
              </Button>
            )}
          </Row>
          <Hint>{t(avatarHintKey(teamsIdentity))}</Hint>
          {avatarError && <ErrorBlock what={avatarError} />}
        </Stack>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-16">
          <Field
            label={t("identity.fields.display_name")}
            hint={t("identity.fields.display_name_hint")}
            aside={
              <InheritedValue
                source={form.display_name.trim() ? "override" : "default"}
                onReset={() => onForm({ display_name: "" })}
                resetLabel={t("profile.inherit")}
              />
            }
          >
            <TextInput
              maxLength={120}
              disabled={disabled}
              placeholder={name}
              value={form.display_name}
              onChange={(event) => onForm({ display_name: event.target.value })}
            />
          </Field>
          <Field
            label={t("identity.fields.accent_color")}
            hint={t("identity.fields.accent_color_hint")}
            error={colorInvalid ? t("profile.color_invalid") : undefined}
          >
            <TextInput
              mono
              maxLength={7}
              disabled={disabled}
              invalid={colorInvalid}
              placeholder="#RRGGBB"
              value={form.accent_color}
              trailing={
                COLOR.test(form.accent_color.trim()) ? (
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: form.accent_color.trim() }}
                    className="block h-18 w-18 rounded-[5px] border border-line"
                  />
                ) : undefined
              }
              onChange={(event) => onForm({ accent_color: event.target.value })}
            />
          </Field>
        </div>
        <Field
          label={t("identity.fields.verbosity")}
          hint={t("identity.fields.verbosity_hint")}
        >
          <Select
            value={form.verbosity || INHERIT}
            disabled={disabled}
            options={[
              {
                value: INHERIT,
                label: t("identity.fields.verbosity_inherit"),
              },
              ...ANSWER_VERBOSITY_LEVELS.map((level) => ({
                value: level,
                label: t(`identity.fields.verbosity_levels.${level}`),
              })),
            ]}
            onChange={(value) =>
              onForm({ verbosity: value === INHERIT ? "" : value })
            }
          />
        </Field>
        <Field
          label={t("identity.fields.short_description")}
          hint={t("identity.fields.short_description_hint")}
          aside={<Counter used={form.short_description.length} max={80} />}
        >
          <TextInput
            maxLength={80}
            disabled={disabled}
            value={form.short_description}
            placeholder={dto.resolved.short_description ?? undefined}
            onChange={(event) =>
              onForm({ short_description: event.target.value })
            }
          />
        </Field>
        <Field
          label={t("identity.fields.long_description")}
          aside={<Counter used={form.long_description.length} max={4000} />}
        >
          <TextArea
            rows={4}
            maxLength={4000}
            disabled={disabled}
            value={form.long_description}
            placeholder={dto.resolved.long_description ?? undefined}
            onChange={(event) =>
              onForm({ long_description: event.target.value })
            }
          />
        </Field>
      </Stack>
    </Pane>
  );
}

export function BoundariesEditor({
  quality,
  customText,
  disabled,
  moderator = false,
  sycophancyError,
  onQuality,
  onCustomText,
}: {
  quality: QualityConfig;
  customText: string;
  disabled: boolean;
  /** #2066 — the sycophancy guard of a moderator is never off. */
  moderator?: boolean;
  sycophancyError?: string;
  onQuality: (next: QualityConfig) => void;
  onCustomText: (next: string) => void;
}) {
  const t = useTranslations("agents");
  // Unset is its own state (the Quality Guard default applies), not "off";
  // a moderator's guard is never off and its unset shows its default.
  const levels: readonly (SycophancyLevel | typeof UNSET)[] = moderator
    ? SYCOPHANCY.filter((level) => level !== "off")
    : [UNSET, ...SYCOPHANCY];
  const sycophancy =
    moderator && (!quality.sycophancy || quality.sycophancy === "off")
      ? MODERATOR_DEFAULT_SYCOPHANCY
      : (quality.sycophancy ?? UNSET);
  const presets = quality.boundaries?.presets ?? [];
  const unknown = findUnknownBoundaryPresets(presets);

  function toggle(id: string, on: boolean) {
    const next = on
      ? [...presets, id]
      : presets.filter((preset) => preset !== id);
    onQuality({
      ...quality,
      boundaries: { ...(quality.boundaries ?? {}), presets: next },
    });
  }

  return (
    <Pane
      title={t("identity.tabs.boundaries")}
      description={t("identity.boundaries.presets_hint")}
      pad={20}
      gap={16}
    >
      <Stack gap={16}>
        <Hint>{t("identity.boundaries.plugin_stack_note")}</Hint>
        {unknown.length > 0 && (
          <InlineNotice
            tone="warn"
            title={t("identity.boundaries.unknown_presets", {
              ids: unknown.join(", "),
            })}
          />
        )}
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-20">
          {CATEGORIES.map((category) => (
            <Stack key={category} gap={8}>
              <span className="text-13 font-medium text-meta">
                {t(`identity.boundaries.categories.${category}`)}
              </span>
              {BOUNDARY_PRESETS.filter(
                (preset) => preset.category === category,
              ).map((preset) => (
                <Checkbox
                  key={preset.id}
                  disabled={disabled}
                  checked={presets.includes(preset.id)}
                  label={t(
                    `personality.boundaries.presets.${snakeKey(preset.labelKey)}`,
                  )}
                  onChange={(event) => toggle(preset.id, event.target.checked)}
                />
              ))}
            </Stack>
          ))}
        </div>
        <Field
          label={t("identity.boundaries.custom_label")}
          hint={t("identity.boundaries.custom_hint")}
        >
          <TextArea
            rows={4}
            disabled={disabled}
            placeholder={t("identity.boundaries.custom_placeholder")}
            value={customText}
            onChange={(event) => onCustomText(event.target.value)}
          />
        </Field>
        <Field
          label={t("boundary.sycophancy")}
          hint={t("identity.boundaries.sycophancy_hint")}
          error={sycophancyError}
        >
          <div>
            <Segmented
              aria-label={t("boundary.sycophancy")}
              value={sycophancy}
              options={levels.map((level) => ({
                value: level,
                label: t(`identity.boundaries.sycophancy_levels.${level}`),
                disabled,
              }))}
              onChange={(level) => {
                const next = { ...quality };
                if (level === UNSET) delete next.sycophancy;
                else next.sycophancy = level;
                onQuality(next);
              }}
            />
          </div>
        </Field>
      </Stack>
    </Pane>
  );
}

export function PromptPreview({
  dto,
  dirty,
  moderator = false,
}: {
  dto: AgentIdentityDto;
  dirty: boolean;
  moderator?: boolean;
}) {
  const t = useTranslations("agents");
  const tDetail = useTranslations("agent_detail");
  return (
    <Pane title={t("identity.tabs.prompt")} pad={20} gap={16}>
      <Stack>
        {moderator && <Hint>{tDetail("moderator.identity.prompt_note")}</Hint>}
        <Hint>
          {dto.composed_family
            ? t("identity.prompt.hint_with_family", {
                family: dto.composed_family,
              })
            : t("identity.prompt.hint")}
        </Hint>
        {dirty && (
          <InlineNotice tone="warn" title={t("identity.prompt.stale")} />
        )}
        {dto.composed_prompt ? (
          <Pre>{dto.composed_prompt}</Pre>
        ) : (
          <Hint>{t("identity.prompt.empty")}</Hint>
        )}
      </Stack>
    </Pane>
  );
}
