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
  refreshing = false,
}: {
  pluginId: string;
  /** The manifest's default mode; in force while nothing is stored. */
  declaredDefault?: AuditMode;
  /**
   * The plugin is being updated or read again: the declared default passed
   * in may be about to change, so no choice is offered until it settles.
   */
  refreshing?: boolean;
}) {
  const t = useTranslations("plugins");
  const [mode, setMode] = useState<AuditMode>(() =>
    effectiveAuditMode(undefined, declaredDefault),
  );
  const [loading, setLoading] = useState(true);
  // The plugin and declared default the shown mode was read for. When either
  // changes the pane reads again, and until that read answers the mode shown
  // may be stale, so no choice is offered.
  const key = `${pluginId}\u0000${declaredDefault ?? ""}`;
  const [readFor, setReadFor] = useState<string | null>(null);
  // A read is in flight; only the latest one settles it.
  const [reading, setReading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState<AuditMode | null>(null);
  // The stored mode could not be read: the mode in force is unknown, so no
  // choice is offered until a read succeeds.
  const [readError, setReadError] = useState<unknown>(undefined);
  const [saveError, setSaveError] = useState<unknown>(undefined);
  // Bumped by every read, at the start of every save and when a save
  // succeeds; a read that is no longer the latest must not replace what a
  // save returned.
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    const readKey = `${pluginId}\u0000${declaredDefault ?? ""}`;
    setReading(true);
    // A confirmation asked against the mode shown before this read is void.
    setPending(null);
    const settle = () => {
      setReadFor(readKey);
      setReading(false);
      setLoading(false);
    };
    await listInstalledSecretKeys(pluginId)
      .then((state) => {
        if (mine !== generation.current) return state;
        setReadError(undefined);
        setMode(
          effectiveAuditMode(
            state.config_values["audit_mode"],
            declaredDefault,
          ),
        );
        settle();
        return state;
      })
      .catch((cause: unknown) => {
        if (mine !== generation.current) return;
        setReadError(cause);
        settle();
      });
  }, [pluginId, declaredDefault]);

  // The latest plugin and loader, for a save that settles after they changed.
  const latest = useRef({ key, load });
  useEffect(() => {
    latest.current = { key, load };
  }, [key, load]);

  useEffect(() => {
    // Reading on mount and whenever the plugin or its default changes is the
    // point; the read marks itself pending so the pane locks until it answers.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const reload = () => void latest.current.load();

  const apply = async (next: AuditMode) => {
    setSaving(true);
    setSaved(false);
    setSaveError(undefined);
    generation.current += 1;
    const ok = await setAuditMode(pluginId, next)
      .then((result) => {
        // A read started while the PATCH ran may predate the write; the
        // stored choice now decides, whatever the declared default.
        generation.current += 1;
        setMode(result.audit_mode);
        setReadError(undefined);
        setReadFor(latest.current.key);
        setReading(false);
        setSaved(true);
        return true;
      })
      .catch((cause: unknown) => {
        setSaveError(cause);
        return false;
      });
    setSaving(false);
    // The failed save invalidated any read in flight: read the mode in force
    // again rather than keep showing one nobody read.
    if (!ok) reload();
  };

  const stale = refreshing || reading || readFor !== key;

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
      ) : readError !== undefined ? (
        <ErrorBlock error={readError} onRetry={reload} />
      ) : (
        <Stack>
          <RadioGroup
            aria-label={t("audit.title")}
            value={(stale ? null : pending) ?? mode}
            disabled={saving || stale || pending !== null}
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
          {pending && !stale && (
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
          {saveError !== undefined && <ErrorBlock error={saveError} />}
        </Stack>
      )}
    </Pane>
  );
}
