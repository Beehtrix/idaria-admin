"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  AgentDot,
  Button,
  ErrorBlock,
  Field,
  Hint,
  Modal,
  Row,
  Stack,
  TextArea,
} from "@/components/ui";

export const MAX_WORKFORCE_PROMPT_CHARS = 8000;

/**
 * Where a workforce plan starts: the administrator says what should exist. The
 * plan itself is shown on the canvas, in the org chart, not in this dialog.
 * Cancelling while the model writes stops the plan (`onClose`).
 */
export function WorkforcePromptModal({
  thinking,
  error,
  onGenerate,
  onClose,
}: {
  thinking: boolean;
  /** The localized sentence of a failed attempt, and its cause. */
  error: { what: string; cause: unknown } | null;
  onGenerate: (prompt: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("agent_workforce");
  const [prompt, setPrompt] = useState("");
  return (
    <Modal
      open
      width={640}
      // A stray click outside must not throw away a plan the model writes;
      // the cancel button stops it on purpose.
      onClose={thinking ? undefined : onClose}
      title={t("modal.title")}
      description={t("modal.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={thinking || prompt.trim().length === 0}
            onClick={() => onGenerate(prompt.trim())}
          >
            {t("button.generate")}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        {error && <ErrorBlock what={error.what} error={error.cause} />}
        <Field label={t("prompt.label")} hint={t("prompt.hint")}>
          <TextArea
            rows={6}
            value={prompt}
            maxLength={MAX_WORKFORCE_PROMPT_CHARS}
            disabled={thinking}
            placeholder={t("prompt.placeholder")}
            onChange={(event) => setPrompt(event.target.value)}
          />
        </Field>
        {thinking ? (
          <Row gap={10} align="center">
            <AgentDot size={18} thinking label={t("thinking.label")} />
            <span className="text-14 text-text">{t("thinking.label")}</span>
          </Row>
        ) : (
          <Hint>{t("prompt.safety")}</Hint>
        )}
      </Stack>
    </Modal>
  );
}
