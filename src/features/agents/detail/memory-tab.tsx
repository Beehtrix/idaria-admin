"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ConfirmAction,
  ErrorBlock,
  Hint,
  InlineNotice,
  Pane,
  Radio,
  RadioGroup,
  Row,
  Skeleton,
  Stack,
  Status,
} from "@/components/ui";
import {
  CONTEXT_MEMORY_MODES,
  type ContextMemoryMode,
  getAgentContextMemory,
  parseContextMemoryMode,
  setAgentContextMemory,
} from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import { useErrorText } from "../shared/use-error-text";
import { isRevisionConflict } from "./agent-errors";
import { useReportUnsaved } from "./unsaved-guard";
import {
  RevisionConflictNotice,
  useAgentErrorText,
} from "./use-agent-error-text";

const CONSEQUENCES = ["team", "agent", "api", "members"] as const;
const OFF_CONSEQUENCES = ["everyone", "notes", "grants"] as const;

function modeKey(mode: string) {
  return mode.replaceAll("-", "_");
}

export function MemoryTab({ slug }: { slug: string }) {
  const t = useTranslations("agents");
  const format = useFormatter();
  const loadErrorText = useErrorText();
  const errorText = useAgentErrorText();
  const memory = useResource(() => getAgentContextMemory(slug), [slug]);
  const [draft, setDraft] = useState<ContextMemoryMode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const pendingDirty =
    draft !== null && memory.data !== undefined && draft !== memory.data.mode;
  useReportUnsaved("context-memory", pendingDirty);

  if (memory.error !== undefined && !memory.data) {
    return (
      <ErrorBlock
        title={t("context_memory.heading")}
        what={loadErrorText(memory.error)}
        error={memory.error}
        onRetry={() => void memory.reload()}
      />
    );
  }
  if (!memory.data) return <Skeleton height={320} />;

  const saved = memory.data.mode;
  const revision = memory.data.revision;
  const value = draft ?? saved;
  const switchedAt = memory.data.switchedFromOffAt;
  const dirty = value !== saved;
  const modes = (
    memory.data.modes.length > 0 ? memory.data.modes : CONTEXT_MEMORY_MODES
  ).map(parseContextMemoryMode);

  async function save() {
    setBusy(true);
    setError(null);
    setConflict(false);
    await setAgentContextMemory(slug, value, revision)
      .then(async () => {
        await memory.reload();
        setDraft(null);
      })
      .catch((cause: unknown) => {
        setConflict(isRevisionConflict(cause));
        setError(errorText(cause));
      });
    setBusy(false);
  }

  /** The confirm dialog shows its own error; a conflict is also offered here. */
  async function confirmSave() {
    setConflict(false);
    await setAgentContextMemory(slug, value, revision)
      .then(async () => {
        await memory.reload();
        setDraft(null);
      })
      .catch((cause: unknown) => {
        if (isRevisionConflict(cause)) setConflict(true);
        throw cause;
      });
  }

  return (
    <Pane
      title={t("context_memory.heading")}
      description={t("context_memory.state_summary", {
        mode: t(`context_memory.modes.${modeKey(saved)}.label`),
      })}
      pad={20}
      gap={16}
    >
      <Stack gap={16}>
        <Hint>{t("context_memory.hint")}</Hint>
        {switchedAt && (
          <InlineNotice tone="warn" title={t("context_memory.switched_title")}>
            {t("context_memory.switched_body", {
              date: format.dateTime(new Date(switchedAt), {
                dateStyle: "medium",
              }),
            })}
          </InlineNotice>
        )}
        <RadioGroup
          label={t("context_memory.mode_label")}
          value={value}
          onChange={(next) => setDraft(parseContextMemoryMode(next))}
        >
          {[...new Set(modes)].map((mode) => (
            <Radio
              key={mode}
              value={mode}
              disabled={busy}
              label={t(`context_memory.modes.${modeKey(mode)}.label`)}
              description={t(
                `context_memory.modes.${modeKey(mode)}.description`,
              )}
            />
          ))}
        </RadioGroup>
        {conflict && (
          <RevisionConflictNotice
            onReload={() => {
              setConflict(false);
              setError(null);
              setDraft(null);
              void memory.reload();
            }}
          />
        )}
        {error && !conflict && <ErrorBlock what={error} />}
        <Row>
          {value === "off" && saved !== "off" ? (
            <ConfirmAction
              level={2}
              tone="warn"
              title={t("context_memory.off_heading")}
              confirmLabel={t("context_memory.off_confirm")}
              confirmVariant="primary"
              acknowledgeLabel={t("context_memory.off_acknowledge")}
              onConfirm={confirmSave}
              trigger={({ start, busy: confirming }) => (
                <Button
                  variant="primary"
                  disabled={busy}
                  loading={confirming}
                  onClick={start}
                >
                  {t("context_memory.save")}
                </Button>
              )}
            >
              <ul className="m-0 flex list-disc flex-col gap-8 pl-18 text-14 leading-[1.5] text-text">
                {OFF_CONSEQUENCES.map((key) => (
                  <li key={key}>{t(`context_memory.off_${key}`)}</li>
                ))}
              </ul>
            </ConfirmAction>
          ) : saved === "off" && value !== "off" ? (
            <ConfirmAction
              level={2}
              tone="warn"
              title={t("context_memory.semantics_heading")}
              confirmLabel={t("context_memory.save")}
              confirmVariant="primary"
              acknowledgeLabel={t("context_memory.acknowledge")}
              onConfirm={confirmSave}
              trigger={({ start, busy: confirming }) => (
                <Button
                  variant="primary"
                  disabled={busy}
                  loading={confirming}
                  onClick={start}
                >
                  {t("context_memory.save")}
                </Button>
              )}
            >
              <ul className="m-0 flex list-disc flex-col gap-8 pl-18 text-14 leading-[1.5] text-text">
                {CONSEQUENCES.map((key) => (
                  <li key={key}>{t(`context_memory.semantics_${key}`)}</li>
                ))}
              </ul>
            </ConfirmAction>
          ) : (
            <Button
              variant="primary"
              disabled={!dirty}
              loading={busy}
              onClick={() => void save()}
            >
              {t("context_memory.save")}
            </Button>
          )}
          {dirty ? (
            <Status tone="warn">{t("status.unsaved", { count: 1 })}</Status>
          ) : (
            <Hint>{t("context_memory.unchanged")}</Hint>
          )}
        </Row>
      </Stack>
    </Pane>
  );
}
