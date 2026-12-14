"use client";

import { useTranslations } from "next-intl";

import {
  Button,
  Code,
  Field,
  Hint,
  Row,
  Stack,
  TextArea,
  TextInput,
} from "@/components/ui";

export type RefKind = "groups" | "agents" | "actions" | "events" | "channels";

export const REF_KINDS: readonly RefKind[] = [
  "groups",
  "agents",
  "actions",
  "events",
  "channels",
];

export const TEXT_KEY_RE = /^[A-Za-z0-9_-]+$/;
export const TEXT_TOKEN_RE = /slot:text:([A-Za-z0-9_-]+)/g;

export type EditableStepText = {
  stepId: string;
  field: "prompt" | "message";
  value: string;
};

export type EditableRefSlot = {
  kind: RefKind;
  key: string;
  originalRef: string;
  labelEn: string;
  labelDe: string;
};

export type EditableTextSlot = {
  key: string;
  labelEn: string;
  labelDe: string;
  defaultValue: string;
};

const GRID = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-12";

export function RefSlotSection({
  slots,
  onPatch,
}: {
  slots: readonly EditableRefSlot[];
  onPatch: (index: number, patch: Partial<EditableRefSlot>) => void;
}) {
  const t = useTranslations("workflows");
  return (
    <Stack>
      <span className="text-13 font-medium text-meta">
        {t("save_template.ref_slots")}
      </span>
      {slots.length === 0 ? (
        <Hint>{t("save_template.no_ref_slots")}</Hint>
      ) : (
        slots.map((slot, index) => (
          <Stack key={`${slot.kind}:${slot.key}`} gap={6}>
            <Row gap={8}>
              <Code size={13} color="text">
                {slot.key}
              </Code>
              <Hint>
                {t(`template.group_${slot.kind}`)} ·{" "}
                {t("save_template.was", { ref: slot.originalRef })}
              </Hint>
            </Row>
            <div className={GRID}>
              <Field label={t("save_template.label_en")} required>
                <TextInput
                  value={slot.labelEn}
                  onChange={(event) =>
                    onPatch(index, { labelEn: event.target.value })
                  }
                />
              </Field>
              <Field label={t("save_template.label_de")}>
                <TextInput
                  value={slot.labelDe}
                  onChange={(event) =>
                    onPatch(index, { labelDe: event.target.value })
                  }
                />
              </Field>
            </div>
          </Stack>
        ))
      )}
    </Stack>
  );
}

export function TextSlotSection({
  slots,
  onPatch,
  onAdd,
  onRemove,
}: {
  slots: readonly EditableTextSlot[];
  onPatch: (index: number, patch: Partial<EditableTextSlot>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}) {
  const t = useTranslations("workflows");
  const keys = slots.map((slot) => slot.key.trim());
  return (
    <Stack>
      <span className="text-13 font-medium text-meta">
        {t("save_template.text_slots")}
      </span>
      <Hint>{t("save_template.text_slots_hint")}</Hint>
      {slots.map((slot, index) => {
        const key = slot.key.trim();
        const invalid = !TEXT_KEY_RE.test(key) || keys.indexOf(key) !== index;
        return (
          <Stack key={index} gap={6}>
            <Code size={13} color="meta">
              {`slot:text:${key || "…"}`}
            </Code>
            <div className={GRID}>
              <Field
                label={t("save_template.text_key")}
                required
                error={
                  invalid ? t("save_template.text_key_invalid") : undefined
                }
              >
                <TextInput
                  mono
                  invalid={invalid}
                  value={slot.key}
                  onChange={(event) =>
                    onPatch(index, { key: event.target.value })
                  }
                />
              </Field>
              <Field label={t("save_template.text_default")}>
                <TextInput
                  value={slot.defaultValue}
                  onChange={(event) =>
                    onPatch(index, { defaultValue: event.target.value })
                  }
                />
              </Field>
              <Field label={t("save_template.label_en")} required>
                <TextInput
                  value={slot.labelEn}
                  onChange={(event) =>
                    onPatch(index, { labelEn: event.target.value })
                  }
                />
              </Field>
              <Field label={t("save_template.label_de")}>
                <TextInput
                  value={slot.labelDe}
                  onChange={(event) =>
                    onPatch(index, { labelDe: event.target.value })
                  }
                />
              </Field>
            </div>
            <div>
              <Button size={32} variant="ghost" onClick={() => onRemove(index)}>
                {t("save_template.remove_text_slot")}
              </Button>
            </div>
          </Stack>
        );
      })}
      <div>
        <Button size={32} icon="plus" onClick={onAdd}>
          {t("save_template.add_text_slot")}
        </Button>
      </div>
    </Stack>
  );
}

export function StepTextsSection({
  fields,
  tokenKeys,
  onChange,
  onInsert,
}: {
  fields: readonly EditableStepText[];
  tokenKeys: readonly string[];
  onChange: (index: number, value: string) => void;
  onInsert: (index: number, key: string) => void;
}) {
  const t = useTranslations("workflows");
  return (
    <Stack>
      <span className="text-13 font-medium text-meta">
        {t("save_template.step_texts")}
      </span>
      {fields.length === 0 ? (
        <Hint>{t("save_template.no_step_texts")}</Hint>
      ) : (
        fields.map((field, index) => (
          <Stack key={`${field.stepId}:${field.field}`} gap={6}>
            <Field
              label={t(`save_template.step_${field.field}`, {
                step: field.stepId,
              })}
            >
              <TextArea
                mono
                rows={3}
                value={field.value}
                onChange={(event) => onChange(index, event.target.value)}
              />
            </Field>
            <Row gap={6}>
              {tokenKeys.map((key) => (
                <Button
                  key={key}
                  size={32}
                  variant="ghost"
                  onClick={() => onInsert(index, key)}
                >
                  {t("save_template.insert_token", { key })}
                </Button>
              ))}
            </Row>
          </Stack>
        ))
      )}
    </Stack>
  );
}
