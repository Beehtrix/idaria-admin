"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Hint,
  Pane,
  Row,
  Select,
  Skeleton,
  Stack,
  Status,
  TextInput,
} from "@/components/ui";
import {
  type BlueprintSettings,
  getBlueprintSettings,
  parseBlueprintSettingIssues,
  saveBlueprintSettings,
} from "@/lib/core/blueprint-settings";
import { blueprintText } from "@/lib/core/blueprints";
import { useResource } from "@/lib/use-resource";

import {
  settingsChangesOf,
  type SettingsDraft,
  settingsDraftOf,
} from "./moderator-logic";
import { useReportUnsaved } from "./unsaved-guard";
import { WorkingModesPane } from "./working-modes-pane";

const INSTANCE = "__instance";

function DefaultsForm({
  slug,
  loaded,
}: {
  slug: string;
  loaded: BlueprintSettings;
}) {
  const t = useTranslations("agent_detail");
  const locale = useLocale();
  const [settings, setSettings] = useState(loaded);
  const [draft, setDraft] = useState<SettingsDraft>(() =>
    settingsDraftOf(loaded),
  );
  const [invalid, setInvalid] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<"idle" | "saved" | "failed">("idle");

  const dirty =
    JSON.stringify(draft) !== JSON.stringify(settingsDraftOf(settings));
  useReportUnsaved("blueprint-settings", dirty);

  async function save() {
    const result = settingsChangesOf(settings, draft);
    if (!result.ok) {
      setInvalid(result.invalid);
      return;
    }
    setInvalid([]);
    setBusy(true);
    setStatus("idle");
    await saveBlueprintSettings(slug, result.changes)
      .then((next) => {
        setSettings(next);
        setDraft(settingsDraftOf(next));
        setStatus("saved");
      })
      .catch((cause: unknown) => {
        const issues = parseBlueprintSettingIssues(cause);
        if (issues) setInvalid(issues.map((issue) => issue.key));
        setStatus("failed");
      });
    setBusy(false);
  }

  return (
    <Stack gap={16}>
      <div className="grid grid-cols-1 items-start gap-16 min-[1200px]:grid-cols-2">
        {settings.fields.map((field) => {
          const label = blueprintText(field.label, locale) ?? field.key;
          const value = draft[field.key] ?? "";
          const error = invalid.includes(field.key)
            ? field.type === "number_list"
              ? t("moderator.defaults.invalid_list", {
                  max: field.max_items ?? 10,
                })
              : t("moderator.defaults.invalid_option")
            : undefined;
          const onChange = (next: string) => {
            setDraft({ ...draft, [field.key]: next });
            setStatus("idle");
          };
          return (
            <Field
              key={field.key}
              label={label}
              hint={blueprintText(field.help, locale)}
              error={error}
            >
              {field.type === "enum" ? (
                <Select
                  value={value === "" ? INSTANCE : value}
                  disabled={busy}
                  options={[
                    {
                      value: INSTANCE,
                      label: t("moderator.defaults.instance_default"),
                    },
                    ...(field.options ?? []).map((option) => ({
                      value: option.value,
                      label:
                        blueprintText(option.label, locale) ?? option.value,
                    })),
                  ]}
                  onChange={(next) => onChange(next === INSTANCE ? "" : next)}
                />
              ) : (
                <TextInput
                  mono
                  inputMode="decimal"
                  disabled={busy}
                  value={value}
                  invalid={error !== undefined}
                  placeholder={t("moderator.defaults.instance_default")}
                  onChange={(event) => onChange(event.target.value)}
                />
              )}
            </Field>
          );
        })}
      </div>
      {status === "failed" && (
        <ErrorBlock what={t("moderator.defaults.save_failed")} />
      )}
      <Row>
        <Button
          variant="primary"
          disabled={!dirty}
          loading={busy}
          onClick={() => void save()}
        >
          {t("moderator.defaults.save")}
        </Button>
        {dirty ? (
          <Status tone="warn">{t("status.unsaved")}</Status>
        ) : status === "saved" ? (
          <Status tone="ok">{t("moderator.defaults.saved")}</Status>
        ) : (
          <Hint>{t("status.no_changes")}</Hint>
        )}
      </Row>
    </Stack>
  );
}

/** ADR 0023 §2 — defaults the moderator starts from, per agent. */
function DefaultsPane({ slug }: { slug: string }) {
  const t = useTranslations("agent_detail");
  const settings = useResource(() => getBlueprintSettings(slug), [slug]);

  let body;
  if (settings.error !== undefined && !settings.data) {
    body = (
      <ErrorBlock
        what={t("moderator.defaults.load_failed")}
        error={settings.error}
        onRetry={() => void settings.reload()}
      />
    );
  } else if (!settings.data) {
    body = <Skeleton height={160} />;
  } else if (settings.data.fields.length === 0) {
    body = <Hint>{t("moderator.defaults.none")}</Hint>;
  } else {
    body = <DefaultsForm key={slug} slug={slug} loaded={settings.data} />;
  }

  return (
    <Pane
      title={t("moderator.defaults.title")}
      description={t("moderator.defaults.hint")}
      pad={20}
      gap={16}
    >
      {body}
    </Pane>
  );
}

export function ModeratorModerationTab({ slug }: { slug: string }) {
  return (
    <Stack gap={16}>
      <DefaultsPane slug={slug} />
      <WorkingModesPane slug={slug} moderator />
    </Stack>
  );
}
