"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  ErrorBlock,
  InlineNotice,
  Stack,
} from "@/components/ui";

import { rebindSession } from "./chat-api";
import { DeleteSessionBody } from "./session-routines";

export function NoAgentRunning() {
  const t = useTranslations("workbench");
  return (
    <InlineNotice
      tone="warn"
      title={t("recovery.none_title")}
      actions={
        <Button size={32} href="/system/llm">
          {t("recovery.open_llm")}
        </Button>
      }
    >
      {t("recovery.none_body")}
    </InlineNotice>
  );
}

/** The pinned agent is gone: bind to the default or drop the chat. */
export function AgentRecovery({
  sessionId,
  slug,
  replaced,
  onRecovered,
  onDelete,
}: {
  sessionId: string;
  slug: string;
  /** #2314 — the pinned agent was deleted and its slug now names another. */
  replaced: boolean;
  onRecovered: () => void;
  onDelete: () => Promise<unknown>;
}) {
  const t = useTranslations("workbench");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  const rebind = async () => {
    setBusy(true);
    setError(undefined);
    await rebindSession(sessionId)
      .then(() => {
        onRecovered();
        return undefined;
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  return (
    <Stack gap={8}>
      <InlineNotice
        tone="warn"
        title={t("recovery.unavailable_title")}
        actions={
          <>
            <Button size={32} loading={busy} onClick={() => void rebind()}>
              {t("recovery.rebind")}
            </Button>
            <ConfirmAction
              level={1}
              tone="down"
              title={t("session.delete_title")}
              confirmLabel={t("session.delete")}
              onConfirm={async () => onDelete()}
              trigger={({ start }) => (
                <Button size={32} variant="danger" onClick={start}>
                  {t("session.delete")}
                </Button>
              )}
            >
              <DeleteSessionBody
                sessionId={sessionId}
                body={t("recovery.delete_body")}
              />
            </ConfirmAction>
          </>
        }
      >
        {t.rich(
          replaced ? "recovery.replaced_body" : "recovery.unavailable_body",
          {
            slug: () => <Code size={13}>{slug}</Code>,
          },
        )}
      </InlineNotice>
      {Boolean(error) && <ErrorBlock error={error} />}
    </Stack>
  );
}
