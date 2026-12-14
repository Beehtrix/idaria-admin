"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Row,
  Stack,
  Switch,
  TextArea,
  TextInput,
} from "@/components/ui";
import type { HelperNode, NodeStatus } from "@/lib/core/agent-builder";
import type { BuilderModelInfo } from "@/lib/core/builder-types";

import { ModelSelect } from "./model-select";

export type HelperDraft = {
  name: string;
  model: string;
  systemPromptOverride: string;
  status: NodeStatus;
};

export function helperDraftOf(node: HelperNode | null): HelperDraft {
  return {
    name: node?.name ?? "",
    model: node?.model ?? "",
    systemPromptOverride: node?.systemPromptOverride ?? "",
    status: node?.status ?? "enabled",
  };
}

/** The body of POST/PATCH `…/helpers`: empty optional text is `null`. */
export function helperInputOf(draft: HelperDraft) {
  return {
    name: draft.name.trim(),
    model: draft.model.trim() || null,
    systemPromptOverride: draft.systemPromptOverride.trim() || null,
    status: draft.status,
  };
}

/** Name, model, instructions and status of one helper. */
export function HelperForm({
  initial,
  models,
  submitLabel,
  error,
  onSubmit,
  onCancel,
}: {
  initial: HelperDraft;
  models: readonly BuilderModelInfo[];
  submitLabel: string;
  error: string | null;
  onSubmit: (draft: HelperDraft) => Promise<void>;
  onCancel?: () => void;
}) {
  const t = useTranslations("agent_detail");
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  async function submit() {
    setBusy(true);
    await onSubmit(draft);
    setBusy(false);
  }

  return (
    <Stack gap={16}>
      <div className="grid grid-cols-1 items-start gap-16 min-[1200px]:grid-cols-2">
        <Field label={t("helper.name")} hint={t("helper.name_hint")} required>
          <TextInput
            maxLength={120}
            disabled={busy}
            value={draft.name}
            onChange={(event) =>
              setDraft({ ...draft, name: event.target.value })
            }
          />
        </Field>
        <Field label={t("helper.model")} hint={t("helper.model_hint")}>
          <ModelSelect
            label={t("helper.model")}
            value={draft.model}
            models={models}
            defaultLabel={t("helper.model_default")}
            disabled={busy}
            onChange={(model) => setDraft({ ...draft, model })}
          />
        </Field>
      </div>
      <Field label={t("helper.prompt")} hint={t("helper.prompt_hint")}>
        <TextArea
          rows={5}
          disabled={busy}
          value={draft.systemPromptOverride}
          onChange={(event) =>
            setDraft({ ...draft, systemPromptOverride: event.target.value })
          }
        />
      </Field>
      <Switch
        checked={draft.status === "enabled"}
        disabled={busy}
        label={t("helper.enabled")}
        onChange={(on) =>
          setDraft({ ...draft, status: on ? "enabled" : "disabled" })
        }
      />
      {error && <ErrorBlock what={error} />}
      <Row>
        <Button
          variant="primary"
          disabled={!dirty || draft.name.trim() === ""}
          loading={busy}
          onClick={() => void submit()}
        >
          {submitLabel}
        </Button>
        {onCancel && (
          <Button variant="ghost" disabled={busy} onClick={onCancel}>
            {t("button.cancel")}
          </Button>
        )}
      </Row>
    </Stack>
  );
}
