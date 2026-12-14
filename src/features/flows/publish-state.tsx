"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { Button, ErrorBlock, Hint, Row, Stack, Status } from "@/components/ui";
import { setConductorWorkflowStatus } from "@/lib/core/api";

export type PublishedWorkflow = {
  slug: string;
  status: "enabled" | "disabled";
};

/**
 * After a publish: a new workflow stays off until the administrator turns it on
 * here, so a schedule or event cannot fire before anyone looked at it.
 */
export function PublishState({
  workflow,
  onEnabled,
}: {
  workflow: PublishedWorkflow;
  onEnabled?: () => void;
}) {
  const t = useTranslations("workflows");
  const [enabled, setEnabled] = useState(workflow.status === "enabled");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  const enable = async () => {
    setBusy(true);
    setError(undefined);
    await setConductorWorkflowStatus(workflow.slug, "enabled")
      .then(() => {
        setEnabled(true);
        onEnabled?.();
        return workflow.slug;
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  if (enabled) {
    return <Status tone="ok">{t("publish.enabled")}</Status>;
  }
  return (
    <Stack gap={8}>
      <Status tone="rest">{t("publish.inactive")}</Status>
      <Hint>{t("publish.inactive_hint", { slug: workflow.slug })}</Hint>
      <Row gap={12}>
        <Button size={32} loading={busy} onClick={() => void enable()}>
          {t("workflow.enable")}
        </Button>
      </Row>
      {Boolean(error) && (
        <ErrorBlock
          error={error}
          what={t("publish.enable_failed")}
          todo={t("publish.enable_failed_next")}
          onRetry={() => void enable()}
        />
      )}
    </Stack>
  );
}
