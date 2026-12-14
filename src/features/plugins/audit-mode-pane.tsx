"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  ConfirmPanel,
  ErrorBlock,
  Hint,
  Pane,
  Radio,
  RadioGroup,
  Skeleton,
  Stack,
} from "@/components/ui";
import { listInstalledSecretKeys, setAuditMode } from "@/lib/core/api";
import type { AuditMode } from "@/lib/core/store-types";

import { effectiveAuditMode } from "./audit-mode";

const MODES: readonly AuditMode[] = ["single-host", "allowlist", "public-web"];

const KEY: Record<AuditMode, string> = {
  "single-host": "single_host",
  allowlist: "allowlist",
  "public-web": "public_web",
};

/** Egress of a web scanner. Widening asks first. */
export function AuditModePane({
  pluginId,
  declaredDefault,
}: {
  pluginId: string;
  /** The manifest's default mode; in force while nothing is stored. */
  declaredDefault?: AuditMode;
}) {
  const t = useTranslations("plugins");
  const [mode, setMode] = useState<AuditMode>(() =>
    effectiveAuditMode(undefined, declaredDefault),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState<AuditMode | null>(null);
  const [error, setError] = useState<unknown>(undefined);
  // The stored mode could not be read: the mode in force is unknown, so no
  // choice is offered until a read succeeds.
  const [unread, setUnread] = useState(false);
  // Bumped by every read and every save; a read that is no longer the latest
  // must not replace what a save returned.
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    await listInstalledSecretKeys(pluginId)
      .then((state) => {
        if (mine !== generation.current) return state;
        setUnread(false);
        setError(undefined);
        setMode(
          effectiveAuditMode(
            state.config_values["audit_mode"],
            declaredDefault,
          ),
        );
        setLoading(false);
        return state;
      })
      .catch((cause: unknown) => {
        if (mine !== generation.current) return;
        setUnread(true);
        setError(cause);
        setLoading(false);
      });
  }, [pluginId, declaredDefault]);

  useEffect(() => {
    void load();
  }, [load]);

  const apply = async (next: AuditMode) => {
    setSaving(true);
    setSaved(false);
    setError(undefined);
    generation.current += 1;
    await setAuditMode(pluginId, next)
      .then((result) => {
        setMode(result.audit_mode);
        setSaved(true);
        return result;
      })
      .catch((cause: unknown) => setError(cause));
    setSaving(false);
  };

  const select = (value: string) => {
    const next = value as AuditMode;
    if (next === mode) return;
    const widening =
      next === "public-web" || (next === "allowlist" && mode === "single-host");
    if (widening) setPending(next);
    else void apply(next);
  };

  return (
    <Pane
      title={t("audit.title")}
      description={t("audit.description")}
      pad={20}
      gap={16}
    >
      {loading ? (
        <Skeleton height={120} />
      ) : unread ? (
        <ErrorBlock error={error} onRetry={() => void load()} />
      ) : (
        <Stack>
          <RadioGroup
            aria-label={t("audit.title")}
            value={pending ?? mode}
            disabled={saving || pending !== null}
            onChange={select}
          >
            {MODES.map((value) => (
              <Radio
                key={value}
                value={value}
                label={t(`audit.${KEY[value]}`)}
                description={t(`audit.${KEY[value]}_help`)}
              />
            ))}
          </RadioGroup>
          {pending && (
            <ConfirmPanel
              standalone
              level={1}
              tone="warn"
              title={t("audit.confirm_title")}
              confirmLabel={t(`audit.confirm_${KEY[pending]}_button`)}
              onConfirm={() => {
                const next = pending;
                setPending(null);
                void apply(next);
              }}
              onCancel={() => setPending(null)}
            >
              {t(`audit.confirm_${KEY[pending]}`)}
            </ConfirmPanel>
          )}
          {saving && <Hint>{t("audit.saving")}</Hint>}
          {saved && <Hint>{t("audit.saved")}</Hint>}
          {error !== undefined && <ErrorBlock error={error} />}
        </Stack>
      )}
    </Pane>
  );
}
