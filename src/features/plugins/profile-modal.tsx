"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Hint,
  ListRow,
  Modal,
  ProgressBeam,
  Row,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import { applyProfile, profileExportUrl } from "@/lib/core/api";
import type {
  ProfileApplyOutcome,
  ProfileSummary,
} from "@/lib/core/profile-types";

import { profileKeptDataSkip } from "./install-kept-data";
import { pluginHref } from "./plugins-api";

type Phase =
  | { kind: "idle" }
  | { kind: "applying"; id: string }
  | { kind: "done"; outcome: ProfileApplyOutcome }
  | { kind: "error"; id: string; error: unknown };

function Outcome({ outcome }: { outcome: ProfileApplyOutcome }) {
  const t = useTranslations("plugins");
  return (
    <Stack gap={14}>
      <Hint>
        {t("profile.stats", {
          installed: outcome.installed.length,
          skipped: outcome.skipped.length,
          errored: outcome.errored.length,
        })}
      </Hint>
      {outcome.installed.length > 0 && (
        <Stack gap={4}>
          <Status tone="ok">{t("profile.installed")}</Status>
          {outcome.installed.map((entry) => (
            <Code key={entry.id} size={12} color="text">
              {entry.id}@{entry.version}
            </Code>
          ))}
        </Stack>
      )}
      {outcome.skipped.length > 0 && (
        <Stack gap={4}>
          <Status tone="neutral">{t("profile.skipped")}</Status>
          {outcome.skipped.map((entry) => (
            <span key={entry.id} className="text-13 text-text">
              <Code size={12} color="text">
                {entry.id}
              </Code>{" "}
              {entry.reason === "capability_provided"
                ? t("profile.skipped_capability", {
                    capability: entry.capability,
                    owner: entry.owner_id,
                  })
                : entry.reason === "kept_data"
                  ? t(
                      profileKeptDataSkip(entry.kept_data) === "unchecked"
                        ? "profile.skipped_kept_data_unchecked"
                        : "profile.skipped_kept_data",
                    )
                  : t("profile.skipped_installed")}
              {entry.reason === "kept_data" && (
                <>
                  {" "}
                  <TextLink href={pluginHref(entry.id)}>
                    {t("profile.open_in_store")}
                  </TextLink>
                </>
              )}
            </span>
          ))}
        </Stack>
      )}
      {outcome.errored.length > 0 && (
        <Stack gap={4}>
          <Status tone="down">{t("profile.errored")}</Status>
          {outcome.errored.map((entry) => (
            <span key={entry.id} className="text-13 text-text">
              <Code size={12} color="text">
                {entry.id}
              </Code>{" "}
              {t(`profile.reason_${entry.reason}`)} · {entry.message}
            </span>
          ))}
        </Stack>
      )}
      {outcome.installed.length > 0 && <Hint>{t("profile.restart_hint")}</Hint>}
      {outcome.errored.length === 0 && <Hint>{t("profile.secrets_hint")}</Hint>}
    </Stack>
  );
}

/** Start profiles while the operator has installed no plugin of their own. */
export function ProfileModal({
  profiles,
  onClose,
  onApplied,
}: {
  profiles: readonly ProfileSummary[];
  onClose: () => void;
  onApplied: () => void;
}) {
  const t = useTranslations("plugins");
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const busy = phase.kind === "applying";
  // The intro describes the state before a choice; it does not belong above
  // a result or an error.
  const choosing = phase.kind === "idle" || busy;

  const apply = async (id: string) => {
    setPhase({ kind: "applying", id });
    await applyProfile(id)
      .then((outcome) => {
        setPhase({ kind: "done", outcome });
        onApplied();
        return outcome;
      })
      .catch((cause: unknown) => setPhase({ kind: "error", id, error: cause }));
  };

  return (
    <Modal
      open
      width={640}
      title={t("profile.title")}
      description={choosing ? t("profile.intro") : undefined}
      onClose={busy ? undefined : onClose}
      footer={
        <Row gap={12} justify="between" className="w-full">
          <TextLink href={profileExportUrl()} external icon="download">
            {t("profile.export")}
          </TextLink>
          <Button
            variant={phase.kind === "done" ? "primary" : "ghost"}
            disabled={busy}
            onClick={onClose}
          >
            {t(phase.kind === "done" ? "profile.done" : "profile.dismiss")}
          </Button>
        </Row>
      }
    >
      {phase.kind === "done" ? (
        <Outcome outcome={phase.outcome} />
      ) : phase.kind === "error" ? (
        <Stack>
          <ErrorBlock
            error={phase.error}
            what={t("profile.failed", { id: phase.id })}
          />
          <Row>
            <Button size={32} onClick={() => setPhase({ kind: "idle" })}>
              {t("profile.try_another")}
            </Button>
          </Row>
        </Stack>
      ) : (
        <Stack gap={10}>
          {busy && <ProgressBeam label={t("profile.applying")} />}
          {profiles.map((profile) => (
            <ListRow
              key={profile.id}
              title={profile.name}
              subtitle={
                <Stack gap={2}>
                  <span>
                    {t.has(`profile.bundled_${profile.id.replace(/-/g, "_")}`)
                      ? t(`profile.bundled_${profile.id.replace(/-/g, "_")}`)
                      : profile.description}
                  </span>
                  <span>
                    <Code size={12} color="meta">
                      {profile.id}
                    </Code>{" "}
                    ·{" "}
                    {t("profile.plugin_count", { count: profile.plugin_count })}
                  </span>
                </Stack>
              }
              trailing={
                <Button
                  size={32}
                  disabled={busy}
                  loading={phase.kind === "applying" && phase.id === profile.id}
                  onClick={() => void apply(profile.id)}
                >
                  {t("profile.apply")}
                </Button>
              }
            />
          ))}
        </Stack>
      )}
    </Modal>
  );
}
