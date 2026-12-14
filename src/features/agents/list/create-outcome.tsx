"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ConfirmAction,
  ErrorBlock,
  InlineNotice,
  Stack,
  VerticalSteps,
} from "@/components/ui";
import { deleteAdminAgent } from "@/lib/core/agents";

import { type CreateFailure, outcomeSteps } from "./create-flow";

/**
 * #2049: a create flow that stopped. Which step failed and why, which went
 * through, what is left. A draft that exists stays until the administrator opens
 * it to fix it, or deletes it here.
 */
export function CreateOutcome({
  result,
  cause,
  onClose,
  onOpen,
}: {
  result: CreateFailure;
  /** The error the failed step threw, when it threw one. */
  cause: unknown;
  onClose: () => void;
  onOpen: (slug: string) => void;
}) {
  const t = useTranslations("agents_index");
  const [deleted, setDeleted] = useState(false);
  const draft = deleted ? null : result.slug;
  const declined = result.error === "declined";

  return (
    <Stack gap={16}>
      {declined ? (
        <InlineNotice tone="warn" title={t("create.declined")} />
      ) : (
        <ErrorBlock
          error={cause}
          what={t("create.failed", {
            step: t(`create.step.${result.failedStep}`),
          })}
          details={cause === undefined ? result.error : undefined}
        />
      )}
      <VerticalSteps
        steps={outcomeSteps(result).map(({ step, state }) => ({
          label: t(`create.step.${step}`),
          meta: state === "pending" ? t("create.step_not_run") : undefined,
          state,
        }))}
      />
      <span className="text-14 leading-[1.5] text-text">
        {draft
          ? t("create.draft_kept", { slug: draft })
          : deleted
            ? t("create.draft_deleted")
            : t("create.not_created")}
      </span>
      <div className="flex flex-wrap justify-end gap-8">
        {draft && (
          <ConfirmAction
            level={1}
            tone="warn"
            title={t("create.delete_draft_title", { slug: draft })}
            confirmLabel={t("create.delete_draft")}
            onConfirm={() =>
              deleteAdminAgent(draft).then(() => setDeleted(true))
            }
            trigger={({ start, busy }) => (
              <Button variant="danger" loading={busy} onClick={start}>
                {t("create.delete_draft")}
              </Button>
            )}
          >
            {t("create.delete_draft_body")}
          </ConfirmAction>
        )}
        <Button variant="ghost" onClick={onClose}>
          {t("create.close")}
        </Button>
        {draft && (
          <Button variant="primary" onClick={() => onOpen(draft)}>
            {t("create.open_draft")}
          </Button>
        )}
      </div>
    </Stack>
  );
}
