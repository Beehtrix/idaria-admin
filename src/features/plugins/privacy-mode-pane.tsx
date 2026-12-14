"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import {
  Button,
  ConfirmPanel,
  ErrorBlock,
  Field,
  Hint,
  Pane,
  Prose,
  Row,
  Segmented,
  Skeleton,
  Stack,
  Status,
  TextInput,
} from "@/components/ui";
import {
  getInstalledPlugin,
  getPrivacyPosture,
  updateInstalledPluginConfig,
} from "@/lib/core/api";

type Mode = "shielded" | "bypass" | "per_tool";

type Pending =
  | { kind: "mode"; next: Mode; tools: string[] }
  | { kind: "tools"; tools: string[] };

function isMode(value: unknown): value is Mode {
  return value === "shielded" || value === "bypass" || value === "per_tool";
}

function scopesToText(stored: unknown): string {
  if (Array.isArray(stored)) {
    return stored
      .filter((item): item is string => typeof item === "string")
      .join(", ");
  }
  return typeof stored === "string" ? stored : "";
}

function parseTools(text: string): string[] {
  return text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Every change that lets more raw data through asks first. */
export function PrivacyModePane({ pluginId }: { pluginId: string }) {
  const t = useTranslations("plugins");
  const [mode, setMode] = useState<Mode | null>(null);
  const [tools, setTools] = useState("");
  const [savedTools, setSavedTools] = useState("");
  const [forced, setForced] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<unknown>(undefined);

  useEffect(() => {
    let current = true;
    const load = async () => {
      const [entry, posture] = await Promise.allSettled([
        getInstalledPlugin(pluginId),
        getPrivacyPosture(),
      ]);
      if (!current) return;
      if (posture.status === "fulfilled") {
        setForced(posture.value.force_shielded);
      }
      if (entry.status === "fulfilled") {
        const config = entry.value.config;
        const stored = config["_privacy_mode"];
        setMode(isMode(stored) ? stored : "shielded");
        const text = scopesToText(config["_privacy_bypass_scopes"]);
        setTools(text);
        setSavedTools(text);
      } else {
        setError(entry.reason);
      }
      setLoaded(true);
    };
    void load();
    return () => {
      current = false;
    };
  }, [pluginId]);

  const apply = async (next: Mode) => {
    const previous = mode;
    setMode(next);
    setSaving(true);
    setError(undefined);
    await updateInstalledPluginConfig(pluginId, { _privacy_mode: next })
      .then((result) => result)
      .catch((cause: unknown) => {
        setMode(previous);
        setError(cause);
      });
    setSaving(false);
  };

  const saveTools = async () => {
    setSaving(true);
    setError(undefined);
    await updateInstalledPluginConfig(pluginId, {
      _privacy_bypass_scopes: tools,
    })
      .then((result) => {
        const text = scopesToText(
          result.updated?.config["_privacy_bypass_scopes"],
        );
        setTools(text);
        setSavedTools(text);
        return result;
      })
      .catch((cause: unknown) => setError(cause));
    setSaving(false);
  };

  const request = (next: Mode) => {
    if (next === mode) return;
    if (next === "bypass") {
      setPending({ kind: "mode", next, tools: [] });
      return;
    }
    const stored = parseTools(savedTools);
    if (next === "per_tool" && stored.length > 0 && mode !== "bypass") {
      setPending({ kind: "mode", next, tools: stored });
      return;
    }
    void apply(next);
  };

  const requestTools = () => {
    const stored = new Set(parseTools(savedTools));
    const added = parseTools(tools).filter((tool) => !stored.has(tool));
    if (added.length > 0) setPending({ kind: "tools", tools: added });
    else void saveTools();
  };

  const confirm = () => {
    const current = pending;
    setPending(null);
    if (current?.kind === "mode") void apply(current.next);
    else if (current) void saveTools();
  };

  const toolCount = parseTools(savedTools).length;

  return (
    <Pane
      title={t("privacy.title")}
      description={t("privacy.description")}
      pad={20}
      gap={16}
    >
      {!loaded ? (
        <Skeleton height={36} width={240} />
      ) : mode === null ? (
        <ErrorBlock error={error} what={t("privacy.load_failed")} />
      ) : (
        <Stack>
          <Row gap={12}>
            <Segmented
              aria-label={t("privacy.title")}
              value={
                forced
                  ? "shielded"
                  : pending?.kind === "mode"
                    ? pending.next
                    : mode
              }
              onChange={request}
              options={(["shielded", "bypass", "per_tool"] as const).map(
                (value) => ({
                  value,
                  label: t(`privacy.mode_${value}`),
                  disabled: forced || saving || pending !== null,
                }),
              )}
            />
            {forced && <Status tone="neutral">{t("privacy.locked")}</Status>}
          </Row>
          <Prose>
            {forced ? t("privacy.locked_help") : t(`privacy.help_${mode}`)}
          </Prose>
          {forced && mode !== "shielded" && (
            <Hint>
              {t("privacy.locked_stored", { mode: t(`privacy.mode_${mode}`) })}
            </Hint>
          )}
          {mode === "per_tool" && !forced && (
            <>
              <Field
                label={t("privacy.tools_label")}
                hint={t("privacy.tools_hint")}
              >
                <TextInput
                  mono
                  value={tools}
                  disabled={saving || pending !== null}
                  placeholder={t("privacy.tools_placeholder")}
                  onChange={(event) => setTools(event.target.value)}
                />
              </Field>
              <Row gap={12}>
                <Button
                  size={32}
                  disabled={saving || pending !== null || tools === savedTools}
                  onClick={requestTools}
                >
                  {t("privacy.tools_save")}
                </Button>
                {toolCount > 0 ? (
                  <Status tone="warn">
                    {t("privacy.tools_raw", { count: toolCount })}
                  </Status>
                ) : (
                  <Status tone="warn">{t("privacy.tools_empty")}</Status>
                )}
                <Hint>{t("privacy.back_without_question")}</Hint>
              </Row>
            </>
          )}
          {pending && (
            <ConfirmPanel
              standalone
              level={1}
              tone="warn"
              title={t("privacy.confirm_title")}
              confirmLabel={t("privacy.confirm_yes")}
              onConfirm={confirm}
              onCancel={() => setPending(null)}
            >
              {pending.kind === "mode" && pending.next === "bypass"
                ? t("privacy.confirm_bypass")
                : t("privacy.confirm_tools", {
                    tools: pending.tools.join(", "),
                  })}
            </ConfirmPanel>
          )}
          {saving && <Hint>{t("privacy.saving")}</Hint>}
          {error !== undefined && (
            <ErrorBlock error={error} what={t("privacy.save_failed")} />
          )}
        </Stack>
      )}
    </Pane>
  );
}
