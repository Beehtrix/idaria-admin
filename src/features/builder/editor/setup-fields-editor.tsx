"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Checkbox,
  Field,
  Hint,
  IconButton,
  Row,
  Select,
  Stack,
  TextArea,
  TextInput,
} from "@/components/ui";
import type { OAuthProvider, SetupField } from "@/lib/core/builder-types";

import {
  fieldHelp,
  fieldLabel,
  helpPatch,
  labelPatch,
} from "./setup-field-text";

const KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

type FieldType = NonNullable<SetupField["type"]>;

const FIELD_TYPES: readonly FieldType[] = [
  "string",
  "secret",
  "url",
  "number",
  "boolean",
  "oauth",
];

function useKeyError(existing: readonly string[]) {
  const t = useTranslations("builder.editor");
  return (key: string) => {
    if (!KEY_PATTERN.test(key)) return t("setup.key_format");
    if (existing.includes(key)) return t("setup.key_taken");
    return undefined;
  };
}

function FieldRow({
  field,
  otherKeys,
  providers,
  disabled,
  onChange,
  onRemove,
}: {
  field: SetupField;
  otherKeys: readonly string[];
  providers: readonly OAuthProvider[];
  disabled: boolean;
  onChange: (patch: Partial<SetupField>) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("builder.editor");
  const locale = useLocale();
  const keyError = useKeyError(otherKeys);
  const [key, setKey] = useState(field.key);
  const [label, setLabel] = useState(() => fieldLabel(field, locale));
  const [description, setDescription] = useState(() =>
    fieldHelp(field, locale),
  );
  const [scopes, setScopes] = useState((field.scopes ?? []).join(", "));
  const error = key !== field.key ? keyError(key) : undefined;
  const type = field.type ?? "string";

  // A language switch: both drafts belong to the old locale, so they start
  // again from the new one before a blur could write them there.
  const [seenLocale, setSeenLocale] = useState(locale);
  if (seenLocale !== locale) {
    setSeenLocale(locale);
    setLabel(fieldLabel(field, locale));
    setDescription(fieldHelp(field, locale));
  }

  // Another window or the builder changed this field.
  const [seen, setSeen] = useState(field);
  if (seen !== field) {
    setSeen(field);
    if (fieldLabel(seen, locale) !== fieldLabel(field, locale)) {
      setLabel(fieldLabel(field, locale));
    }
    if (fieldHelp(seen, locale) !== fieldHelp(field, locale)) {
      setDescription(fieldHelp(field, locale));
    }
    if (seen.scopes?.join() !== field.scopes?.join()) {
      setScopes((field.scopes ?? []).join(", "));
    }
  }

  const commitScopes = () => {
    const next = scopes
      .split(",")
      .map((scope) => scope.trim())
      .filter((scope) => scope.length > 0);
    if (next.join(",") === (field.scopes ?? []).join(",")) return;
    onChange({ scopes: next.length > 0 ? next : undefined });
  };

  return (
    <li className="flex min-w-0 flex-col gap-10 rounded-control border border-line bg-surface p-12">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] items-start gap-12">
        <Field label={t("setup.key")} error={error}>
          <TextInput
            mono
            value={key}
            disabled={disabled}
            onChange={(event) => setKey(event.target.value)}
            onBlur={() => {
              if (key !== field.key && !keyError(key)) onChange({ key });
            }}
          />
        </Field>
        <Field label={t("setup.label")}>
          <TextInput
            value={label}
            disabled={disabled}
            onChange={(event) => setLabel(event.target.value)}
            onBlur={() => {
              if (label !== fieldLabel(field, locale)) {
                onChange(labelPatch(field, locale, label));
              }
            }}
          />
        </Field>
        <Field label={t("setup.type")}>
          <Select<FieldType>
            value={type}
            disabled={disabled}
            options={FIELD_TYPES.map((value) => ({
              value,
              label: t(`setup.type_${value}`),
            }))}
            onChange={(next) =>
              onChange(
                next === "oauth"
                  ? { type: next }
                  : { type: next, provider: undefined, scopes: undefined },
              )
            }
          />
        </Field>
      </div>
      <Field label={t("setup.field_description")}>
        <TextArea
          rows={2}
          value={description}
          disabled={disabled}
          onChange={(event) => setDescription(event.target.value)}
          onBlur={() => {
            if (description !== fieldHelp(field, locale)) {
              onChange(helpPatch(field, locale, description));
            }
          }}
        />
      </Field>
      {type === "oauth" && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] items-start gap-12">
          <Field
            label={t("setup.oauth_provider")}
            hint={providers.length === 0 ? t("setup.oauth_none") : undefined}
          >
            <Select
              value={field.provider ?? ""}
              disabled={disabled || providers.length === 0}
              placeholder={t("setup.oauth_pick")}
              options={providers.map((provider) => ({
                value: provider.id,
                label: provider.id,
                mono: true,
              }))}
              onChange={(provider) => onChange({ provider })}
            />
          </Field>
          <Field label={t("setup.oauth_scopes")} hint={t("setup.oauth_hint")}>
            <TextInput
              mono
              value={scopes}
              disabled={disabled}
              onChange={(event) => setScopes(event.target.value)}
              onBlur={commitScopes}
            />
          </Field>
        </div>
      )}
      <Row justify="between">
        <Checkbox
          label={t("setup.required")}
          checked={field.required === true}
          disabled={disabled}
          onChange={(event) => onChange({ required: event.target.checked })}
        />
        <IconButton
          icon="x"
          size={26}
          disabled={disabled}
          label={t("setup.remove", { key: field.key })}
          onClick={onRemove}
        />
      </Row>
    </li>
  );
}

export function SetupFieldsEditor({
  fields,
  providers,
  disabled,
  onReplace,
}: {
  fields: readonly SetupField[];
  providers: readonly OAuthProvider[];
  disabled: boolean;
  /** Every change replaces the whole list on the server. */
  onReplace: (next: SetupField[]) => void;
}) {
  const t = useTranslations("builder.editor");
  const safe = fields.filter(
    (field) => field !== null && typeof field === "object" && "key" in field,
  );
  const [key, setKey] = useState("");
  const [type, setType] = useState<FieldType>("string");
  const [required, setRequired] = useState(false);
  const keyError = useKeyError(safe.map((field) => field.key));
  const trimmed = key.trim();
  const error = trimmed ? keyError(trimmed) : undefined;

  const add = () => {
    if (!trimmed || error) return;
    onReplace([...safe, { key: trimmed, type, required }]);
    setKey("");
    setRequired(false);
  };

  return (
    <Stack>
      {safe.length === 0 ? (
        <Hint>{t("setup.empty")}</Hint>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-8 p-0">
          {safe.map((field, index) => (
            <FieldRow
              key={`${field.key}-${index}`}
              field={field}
              providers={providers}
              disabled={disabled}
              otherKeys={safe
                .filter((_, other) => other !== index)
                .map((entry) => entry.key)}
              onChange={(patch) =>
                onReplace(
                  safe.map((entry, other) =>
                    other === index ? { ...entry, ...patch } : entry,
                  ),
                )
              }
              onRemove={() =>
                onReplace(safe.filter((_, other) => other !== index))
              }
            />
          ))}
        </ul>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_160px_auto_auto] items-start gap-12 max-md:grid-cols-1">
        <Field label={t("setup.new_key")} error={error}>
          <TextInput
            mono
            value={key}
            disabled={disabled}
            placeholder={t("setup.new_key_placeholder")}
            onChange={(event) => setKey(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                add();
              }
            }}
          />
        </Field>
        <Field label={t("setup.type")}>
          <Select<FieldType>
            value={type}
            disabled={disabled}
            options={FIELD_TYPES.map((value) => ({
              value,
              label: t(`setup.type_${value}`),
            }))}
            onChange={setType}
          />
        </Field>
        <Field label="">
          <div className="flex h-42 items-center">
            <Checkbox
              label={t("setup.required")}
              checked={required}
              disabled={disabled}
              onChange={(event) => setRequired(event.target.checked)}
            />
          </div>
        </Field>
        <Field label="">
          <div className="flex h-42 items-center">
            <Button
              size={32}
              icon="plus"
              disabled={disabled || !trimmed || Boolean(error)}
              onClick={add}
            >
              {t("setup.add")}
            </Button>
          </div>
        </Field>
      </div>
      <Hint>{t("setup.key_rule")}</Hint>
    </Stack>
  );
}
