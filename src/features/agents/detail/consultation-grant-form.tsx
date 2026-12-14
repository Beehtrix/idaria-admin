"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Checkbox,
  Code,
  ErrorBlock,
  Field,
  Hint,
  Modal,
  Select,
  Stack,
  TextInput,
} from "@/components/ui";
import type { AdminAgentDto } from "@/lib/core/agents";
import {
  type ConsultationGrantDto,
  type ConsultationGrantInput,
  DISCLOSURE_LEVELS,
  type DisclosureLevel,
  MEMORY_ACCESS_MODES,
  type MemoryAccessMode,
} from "@/lib/core/consultation";

import {
  clampCalls,
  DEFAULT_CALLS_PER_DAY,
  DEFAULT_CALLS_PER_TURN,
  effectiveLevel,
  FORM_DISCLOSURE_KEYS,
  MAX_CALLS_PER_DAY,
  MAX_CALLS_PER_TURN,
  offeredCapabilities,
} from "./consultation-logic";
import { ConsultationReach } from "./consultation-reach";

/**
 * Spec 2042 §5.4 — one directed grant A → B. Capabilities are derived, never
 * typed: only plugins both agents hold enabled are offered.
 */
export function ConsultationGrantForm({
  self,
  targets,
  editing,
  initialTo,
  error,
  onSubmit,
  onClose,
}: {
  self: AdminAgentDto;
  targets: readonly AdminAgentDto[];
  editing: ConsultationGrantDto | null;
  /** A new grant whose target is already chosen (drawn on the canvas). */
  initialTo?: string;
  error: string | null;
  onSubmit: (to: string, input: ConsultationGrantInput) => Promise<void>;
  onClose: () => void;
}) {
  const t = useTranslations("agent_detail");
  const [to, setTo] = useState(editing?.to ?? initialTo ?? "");
  const [capabilities, setCapabilities] = useState<string[]>(
    editing ? [...editing.allowedCapabilities] : [],
  );
  const [memoryAccess, setMemoryAccess] = useState<MemoryAccessMode>(
    editing?.memoryAccess ?? "none",
  );
  const [disclosure, setDisclosure] = useState<Record<string, DisclosureLevel>>(
    editing?.disclosure ?? {},
  );
  const [perTurn, setPerTurn] = useState(
    String(editing?.maxCallsPerTurn ?? DEFAULT_CALLS_PER_TURN),
  );
  const [perDay, setPerDay] = useState(
    String(editing?.maxCallsPerDay ?? DEFAULT_CALLS_PER_DAY),
  );
  const [busy, setBusy] = useState(false);

  const target = targets.find((agent) => agent.slug === to);
  const { shared, stale } = offeredCapabilities(
    self,
    target,
    editing?.allowedCapabilities ?? [],
  );
  const offered = [...shared, ...stale];

  async function submit() {
    if (!to) return;
    setBusy(true);
    await onSubmit(to, {
      allowedCapabilities: capabilities.filter((id) => offered.includes(id)),
      memoryAccess,
      disclosure,
      maxCallsPerTurn: clampCalls(
        perTurn,
        MAX_CALLS_PER_TURN,
        DEFAULT_CALLS_PER_TURN,
      ),
      maxCallsPerDay: clampCalls(
        perDay,
        MAX_CALLS_PER_DAY,
        DEFAULT_CALLS_PER_DAY,
      ),
    });
    setBusy(false);
  }

  return (
    <Modal
      open
      width={620}
      onClose={busy ? undefined : onClose}
      title={
        editing
          ? t("consultation.form_edit", { agent: editing.to })
          : t("consultation.form_new")
      }
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!to}
            loading={busy}
            onClick={() => void submit()}
          >
            {t("consultation.save")}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        <Field label={t("consultation.target")}>
          <Select
            value={to}
            disabled={editing !== null}
            placeholder={
              targets.length === 0
                ? t("consultation.target_none")
                : t("consultation.target_placeholder")
            }
            options={targets.map((agent) => ({
              value: agent.slug,
              label: agent.name,
              description: agent.slug,
            }))}
            onChange={(next) => {
              setTo(next);
              setCapabilities([]);
            }}
          />
        </Field>
        {target && (
          <ConsultationReach
            name={target.name}
            ownChannels={target.own_bot_channels}
          />
        )}
        <Field
          label={t("consultation.capabilities")}
          hint={t("consultation.capabilities_hint")}
        >
          <Stack gap={8}>
            {to && offered.length === 0 && (
              <Hint>{t("consultation.capabilities_none")}</Hint>
            )}
            {offered.map((id) => (
              <Checkbox
                key={id}
                checked={capabilities.includes(id)}
                label={<Code size={12}>{id}</Code>}
                description={
                  stale.includes(id)
                    ? t("consultation.capability_not_shared")
                    : undefined
                }
                onChange={(event) =>
                  setCapabilities((current) =>
                    event.target.checked
                      ? [...current.filter((c) => c !== id), id]
                      : current.filter((c) => c !== id),
                  )
                }
              />
            ))}
          </Stack>
        </Field>
        <Field
          label={t("consultation.memory_access")}
          hint={t("consultation.memory_access_hint")}
        >
          <Select
            value={memoryAccess}
            options={MEMORY_ACCESS_MODES.map((mode) => ({
              value: mode,
              label: t(`consultation.memory.${mode}`),
            }))}
            onChange={setMemoryAccess}
          />
        </Field>
        <Field
          label={t("consultation.disclosure")}
          hint={t("consultation.disclosure_hint")}
        >
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-12">
            {FORM_DISCLOSURE_KEYS.map((key) => (
              <Field key={key} label={t(`consultation.disclosure_key.${key}`)}>
                <Select
                  value={effectiveLevel(disclosure, key)}
                  options={DISCLOSURE_LEVELS.map((level) => ({
                    value: level,
                    label: t(`consultation.level.${level}`),
                  }))}
                  onChange={(level) =>
                    setDisclosure((current) => ({ ...current, [key]: level }))
                  }
                />
              </Field>
            ))}
          </div>
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-12">
          <Field
            label={t("consultation.per_turn", { max: MAX_CALLS_PER_TURN })}
          >
            <TextInput
              type="number"
              min={1}
              max={MAX_CALLS_PER_TURN}
              value={perTurn}
              onChange={(event) => setPerTurn(event.target.value)}
            />
          </Field>
          <Field label={t("consultation.per_day", { max: MAX_CALLS_PER_DAY })}>
            <TextInput
              type="number"
              min={1}
              max={MAX_CALLS_PER_DAY}
              value={perDay}
              onChange={(event) => setPerDay(event.target.value)}
            />
          </Field>
        </div>
        {error && <ErrorBlock what={error} />}
      </Stack>
    </Modal>
  );
}
