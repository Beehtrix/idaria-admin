"use client";

import { useTranslations } from "next-intl";

import {
  InlineNotice,
  PageNotice,
  PageNotices,
  TextLink,
  Unfold,
} from "@/components/ui";
import type { PrivacyPosture } from "@/lib/core/api";
import { platformNotice } from "@/lib/core/platform-health";
import { PRIVACY_SHIELD_ID } from "@/lib/core/privacy-shield";

import type { DashboardData } from "./use-dashboard-data";

const PRIVACY_SHIELD_HREF = `/capabilities/plugins/${encodeURIComponent(PRIVACY_SHIELD_ID)}`;
const FIELDS_HREF = "/privacy/fields";

function count(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

function fieldNumbers(posture: PrivacyPosture) {
  const needing = count(posture.fields_needing_clarification);
  const conflicts = count(posture.fields_confirmed_conflict);
  const revoked = count(posture.fields_auto_revoked);
  const open = needing + count(posture.fields_suggested_open);
  const clarify = needing - conflicts - revoked;
  return {
    waiting: Math.max(0, open - revoked),
    revoked,
    approved: count(posture.fields_auto_approved_new),
    waitingStatus:
      clarify > 0
        ? "needs_clarification"
        : conflicts > 0
          ? "confirmed_conflict"
          : "suggested",
  };
}

function PlatformNotice({ data }: { data: DashboardData }) {
  const t = useTranslations("dashboard");
  if (data.health.data === undefined) return null;
  const notice = platformNotice({
    health: data.health.data.health,
    vault: data.vault.data ?? null,
    databaseUnavailable: data.databaseUnavailable,
  });
  // The dev key sits at the foot of the sidebar, on every page.
  if (notice === null || notice.kind === "devMasterKey") return null;

  const database = notice.kind === "databaseUnreachable";
  return (
    <PageNotice
      tone="down"
      title={t(database ? "notice.database_title" : "notice.middleware_title")}
      actions={
        <TextLink href="/system/platform" icon="arrow-right">
          {t("notice.platform_action")}
        </TextLink>
      }
    >
      {t(database ? "notice.database_body" : "notice.middleware_body")}
    </PageNotice>
  );
}

function PrivacyNotices({ posture }: { posture: PrivacyPosture }) {
  const t = useTranslations("dashboard");
  const guardLink = (
    <TextLink href={PRIVACY_SHIELD_HREF} icon="arrow-right">
      {t("notice.privacy_action")}
    </TextLink>
  );

  if (!posture.shield_active) {
    const body =
      posture.provider_ids.length > 0
        ? "notice.shield_not_running"
        : posture.force_shielded
          ? "notice.shield_forced"
          : "notice.shield_off";
    return (
      <PageNotice
        tone="down"
        title={t("notice.shield_title")}
        actions={guardLink}
      >
        {t(body)}
      </PageNotice>
    );
  }

  const detector = posture.name_detector;
  const state = detector?.state;
  const showDetector =
    state === "unreachable" ||
    (state === "unconfigured" && detector?.prompt_masking === true);
  if (!showDetector) return null;
  const key = state === "unreachable" ? "unreachable" : "off";
  return (
    <InlineNotice
      tone="warn"
      title={t(`notice.detector_${key}_title`)}
      actions={guardLink}
    >
      {t(`notice.detector_${key}_body`)}
    </InlineNotice>
  );
}

function FieldNotice({ posture }: { posture: PrivacyPosture }) {
  const t = useTranslations("dashboard");
  const { waiting, revoked, approved, waitingStatus } = fieldNumbers(posture);
  if (waiting + revoked + approved === 0) return null;

  const lines = [
    waiting > 0 && t("notice.fields_waiting", { count: waiting }),
    revoked > 0 && t("notice.fields_revoked", { count: revoked }),
    approved > 0 && t("notice.fields_approved", { count: approved }),
  ].filter((line): line is string => line !== false);
  const status =
    waiting > 0
      ? waitingStatus
      : revoked > 0
        ? "auto_revoked"
        : "auto_approved";

  return (
    <InlineNotice
      tone="info"
      icon="list-add"
      title={lines[0]}
      actions={
        <TextLink href={`${FIELDS_HREF}?status=${status}`} icon="arrow-right">
          {t("notice.fields_action")}
        </TextLink>
      }
    >
      {lines.slice(1).join(" · ") || undefined}
    </InlineNotice>
  );
}

/** A failed posture read shows nothing: unknown is no evidence of „off“. */
export function DashboardNotices({ data }: { data: DashboardData }) {
  const posture = data.privacy.data;
  return (
    // Hidden until a notice arrives, then it unfolds instead of pushing the page.
    <Unfold open className="not-has-[[data-page-notices]>*]:hidden">
      <PageNotices>
        <PlatformNotice data={data} />
        {posture && <PrivacyNotices posture={posture} />}
        {posture && <FieldNotice posture={posture} />}
      </PageNotices>
    </Unfold>
  );
}
