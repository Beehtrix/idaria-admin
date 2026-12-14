"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Checkbox,
  ErrorBlock,
  Field,
  Hint,
  Pane,
  Stack,
  TextInput,
} from "@/components/ui";
import {
  createFirstAgent,
  type FirstRunOnboardingDto,
  getFirstRunOnboarding,
} from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import type { BroadReachGuard } from "../shared/broad-reach";
import { errorCodeOf, useErrorText } from "../shared/use-error-text";

/** Refusals the administrator answers with another name (the slug comes from it). */
const RENAME_CODES: ReadonlySet<string> = new Set([
  "slug_taken",
  "slug_state_remains",
]);
const NAME_MAX = 120;
const DESCRIPTION_MAX = 2000;

/** The runtime is down (503): the page says so already. */
async function loadOnboarding(): Promise<FirstRunOnboardingDto | null> {
  return getFirstRunOnboarding().catch((cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 503) return null;
    throw cause;
  });
}

/**
 * #2054, spec 2042 §7: a fresh installation starts with no agent holding any
 * capability. The first agent is created here with an explicit choice of
 * capabilities; nothing is preselected and none is a valid choice. Gone once
 * the middleware says the flow is no longer due.
 */
export function FirstAgentPane({
  guard,
  onCreated,
}: {
  guard: BroadReachGuard;
  onCreated: () => Promise<void>;
}) {
  const t = useTranslations("agents_index");
  const errorText = useErrorText();
  const offer = useResource(() => loadOnboarding());
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  if (offer.error !== undefined && !offer.data) {
    return (
      <ErrorBlock
        title={t("first_run.load_error")}
        error={offer.error}
        onRetry={() => void offer.reload()}
      />
    );
  }
  if (!offer.data?.required) return null;
  const capabilities = offer.data.capabilities;

  function toggle(id: string) {
    setChosen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    setError(undefined);
    const created = await guard(trimmed, (confirm) =>
      createFirstAgent(
        {
          name: trimmed,
          ...(description.trim() ? { description: description.trim() } : {}),
          plugin_ids: [...chosen],
        },
        { confirmBroadReach: confirm },
      ),
    ).catch((cause: unknown) => {
      setError(cause);
      return undefined;
    });
    if (created) {
      await offer.reload();
      await onCreated();
    }
    setBusy(false);
  }

  const code = errorCodeOf(error);

  return (
    <Pane
      title={t("first_run.title")}
      description={t("first_run.body")}
      pad={20}
      gap={16}
    >
      <Stack gap={16}>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-20">
          <Field label={t("first_run.name")} required>
            <TextInput
              value={name}
              maxLength={NAME_MAX}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field
            label={t("first_run.description")}
            qualifier={t("label.optional")}
          >
            <TextInput
              value={description}
              maxLength={DESCRIPTION_MAX}
              disabled={busy}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>
        </div>
        <Stack gap={8}>
          <span className="text-13 font-medium text-meta">
            {t("first_run.capabilities")}
          </span>
          <Hint>{t("first_run.capabilities_hint")}</Hint>
          {capabilities.length === 0 ? (
            <Hint>{t("first_run.capabilities_empty")}</Hint>
          ) : (
            <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-8">
              {capabilities.map((capability) => (
                <Checkbox
                  key={capability.id}
                  label={capability.name}
                  checked={chosen.has(capability.id)}
                  disabled={busy}
                  onChange={() => toggle(capability.id)}
                />
              ))}
            </div>
          )}
        </Stack>
        {error !== undefined && (
          <ErrorBlock
            error={error}
            what={errorText(error)}
            todo={
              code !== null && RENAME_CODES.has(code)
                ? t("first_run.rename_hint")
                : undefined
            }
          />
        )}
        <div>
          <Button
            variant="primary"
            disabled={name.trim() === ""}
            loading={busy}
            onClick={() => void submit()}
          >
            {t("first_run.submit")}
          </Button>
        </div>
      </Stack>
    </Pane>
  );
}
