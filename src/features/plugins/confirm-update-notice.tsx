"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  ErrorBlock,
  InlineNotice,
  Row,
  Stack,
} from "@/components/ui";

import {
  confirmPluginUpdate,
  confirmUpdateCode,
  type ConfirmUpdateResult,
  toolsFromActivationDetail,
  waitingUpdate,
} from "./confirm-update";
import { OkNotice, TechnicalDetail } from "./plugin-text";

function ToolList({ tools }: { tools: readonly string[] }) {
  if (tools.length === 0) return null;
  return (
    <Row gap={6}>
      {tools.map((id) => (
        <Code key={id}>{id}</Code>
      ))}
    </Row>
  );
}

/**
 * ADR-0423 — the plugin did not start because this version runs tools as
 * agent tools that were workflow-only before. The administrator confirms the
 * version they see; another one waiting is shown and asked again.
 */
export function ConfirmUpdateNotice({
  pluginId,
  pluginName,
  version,
  detail,
  onConfirmed,
}: {
  pluginId: string;
  pluginName: string;
  /** The version that waits (the catalog's). */
  version: string;
  /** The kernel's activation message; it names the tools. */
  detail: string | null;
  onConfirmed: () => void;
}) {
  const t = useTranslations("plugins");
  const [waiting, setWaiting] = useState({
    toVersion: version,
    tools: toolsFromActivationDetail(detail),
  });
  const [done, setDone] = useState<ConfirmUpdateResult | null>(null);

  if (done) {
    return (
      <OkNotice
        title={t("confirm_update.done", {
          name: pluginName,
          version: done.toVersion,
        })}
      >
        {done.activated
          ? null
          : t(
              done.restartPending
                ? "confirm_update.restart_pending"
                : "confirm_update.stays_inactive",
            )}
      </OkNotice>
    );
  }

  const confirm = async () => {
    await confirmPluginUpdate(pluginId, waiting.toVersion)
      .then((result) => {
        setDone(result);
        // A plugin that runs again reads its new state; one that waits for a
        // restart or stays inactive keeps this notice, which says so.
        if (result.activated) onConfirmed();
        return result;
      })
      .catch((cause: unknown) => {
        const other = waitingUpdate(cause);
        if (other) setWaiting(other);
        // The kernel recorded the confirmation before a failed start, and
        // nothing waits any more: the page reads the real state.
        const code = confirmUpdateCode(cause);
        if (
          code === "runtime.nothing_to_confirm" ||
          code === "runtime.reactivate_failed"
        ) {
          onConfirmed();
        }
        throw cause;
      });
  };

  const body = (
    <Stack gap={6}>
      <span>
        {t("confirm_update.body", {
          count: waiting.tools.length,
          version: waiting.toVersion,
        })}
      </span>
      <ToolList tools={waiting.tools} />
      <span>{t("confirm_update.consequence")}</span>
    </Stack>
  );

  return (
    <InlineNotice
      tone="warn"
      title={t("activation.update_confirmation_required.what")}
      actions={
        <ConfirmAction
          level={1}
          tone="warn"
          title={t("confirm_update.title", {
            name: pluginName,
            version: waiting.toVersion,
          })}
          confirmLabel={t("confirm_update.yes")}
          confirmVariant="primary"
          trigger={({ start, busy }) => (
            <Button size={32} loading={busy} onClick={start}>
              {t("confirm_update.button")}
            </Button>
          )}
          renderError={(error) => {
            const code = confirmUpdateCode(error);
            return (
              <ErrorBlock
                error={error}
                what={
                  code
                    ? t(`confirm_update.error.${code.replace("runtime.", "")}`)
                    : undefined
                }
              />
            );
          }}
          onConfirm={confirm}
        >
          {body}
        </ConfirmAction>
      }
    >
      <Stack gap={6}>
        {body}
        {detail ? <TechnicalDetail>{detail}</TechnicalDetail> : null}
      </Stack>
    </InlineNotice>
  );
}
