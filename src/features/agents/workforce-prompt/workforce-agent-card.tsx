"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  AxisMeter,
  Button,
  Field,
  Hint,
  IconButton,
  Mono,
  Row,
  Stack,
  Status,
  Switch,
  TextArea,
  TextInput,
  Unfold,
} from "@/components/ui";

import type { WorkforcePlanAgent } from "./workforce-plan-api";
import { personalityAxes } from "./workforce-plan-logic";
import type { PlanAgentStanding } from "./workforce-plan-overlay";

/** How many axes the card shows; the strongest deviations come first. */
const SHOWN_AXES = 5;

export type WorkforceAgentCardProps = {
  agent: WorkforcePlanAgent;
  /** New agents are created; the others exist and are changed. */
  isNew: boolean;
  /** What the card calls it: an existing agent is a proposal until a step writes to it. */
  standing: PlanAgentStanding;
  capabilityName: (id: string) => string;
  /** A tool of the capability writes in a connected system. */
  capabilityWrites: (id: string) => boolean;
  /** Name of the package template the agent started from, with its package. */
  templateName?: string;
  disabled: boolean;
  onChange: (change: Partial<WorkforcePlanAgent>) => void;
  onRemoveCapability: (id: string) => void;
  onRemove: () => void;
};

/** One agent of a workforce plan, as a draft the administrator can still change. */
export function WorkforceAgentCard({
  agent,
  isNew,
  standing,
  capabilityName,
  capabilityWrites,
  templateName,
  disabled,
  onChange,
  onRemoveCapability,
  onRemove,
}: WorkforceAgentCardProps) {
  const t = useTranslations("agent_workforce");
  const ta = useTranslations("agents");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(agent.name);
  const [role, setRole] = useState(agent.role ?? "");
  const [instructions, setInstructions] = useState(agent.instructions ?? "");
  const axes = personalityAxes(agent).slice(0, SHOWN_AXES);

  const commit = (change: Partial<WorkforcePlanAgent>) => {
    const changed = Object.entries(change).some(
      ([key, value]) => agent[key as keyof WorkforcePlanAgent] !== value,
    );
    if (changed) onChange(change);
  };

  return (
    <article className="flex min-w-0 flex-col gap-12 rounded-panel border border-dashed border-line-strong bg-surface p-16">
      <Row justify="between" align="center" gap={8}>
        <Stack gap={2} className="min-w-0">
          <span className="truncate text-15 font-medium text-ink">
            {agent.name}
          </span>
          <Mono size={12} color="meta">
            {agent.slug}
          </Mono>
        </Stack>
        <Row gap={8} align="center">
          <Status tone={isNew ? "ok" : "neutral"} size={12}>
            {t(`card.${standing}`)}
          </Status>
          <IconButton
            icon="x"
            size={26}
            label={t("card.remove", { name: agent.name })}
            disabled={disabled}
            onClick={onRemove}
          />
        </Row>
      </Row>

      {agent.role && <span className="text-13 text-text">{agent.role}</span>}

      {templateName && (
        <span className="text-12 text-meta">
          {t("card.template", { template: templateName })}
        </span>
      )}

      {axes.length > 0 && (
        <Stack gap={6}>
          {axes.map(({ axis, value }) => (
            <AxisMeter
              key={axis}
              label={
                ta.has(`axis.${axis}.label`) ? ta(`axis.${axis}.label`) : axis
              }
              value={value}
            />
          ))}
        </Stack>
      )}
      {agent.personality?.custom_notes && (
        <Hint>{agent.personality.custom_notes}</Hint>
      )}

      <Stack gap={4}>
        <span className="text-12 text-meta">{t("card.capabilities")}</span>
        {agent.capabilities.length === 0 ? (
          <Hint>{t("card.capabilities_none")}</Hint>
        ) : (
          <ul className="flex flex-col">
            {agent.capabilities.map((id) => (
              <li
                key={id}
                className="flex h-32 items-center gap-8 border-b border-line text-13"
              >
                <span className="min-w-0 flex-1 truncate text-text">
                  {capabilityName(id)}
                </span>
                {capabilityWrites(id) && (
                  <Status tone="warn" size={12}>
                    {t("card.writes")}
                  </Status>
                )}
                <IconButton
                  icon="x"
                  size={26}
                  label={t("card.remove_capability", {
                    capability: capabilityName(id),
                  })}
                  disabled={disabled}
                  onClick={() => onRemoveCapability(id)}
                />
              </li>
            ))}
          </ul>
        )}
      </Stack>

      <Switch
        checked={agent.available_to_everyone}
        disabled={disabled}
        onChange={(checked) => onChange({ available_to_everyone: checked })}
        label={t("card.available_label")}
        description={t(
          agent.available_to_everyone
            ? "card.available_on"
            : isNew
              ? "card.available_off"
              : "card.available_keep",
        )}
      />

      <Row>
        <Button
          variant="ghost"
          size={32}
          icon={open ? "chevron-down" : "chevron-right"}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {t("card.edit")}
        </Button>
      </Row>
      <Unfold open={open}>
        {open && (
          <Stack gap={12}>
            <Field label={t("card.name")}>
              <TextInput
                value={name}
                disabled={disabled || !isNew}
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
                onBlur={() => name.trim() && commit({ name: name.trim() })}
              />
            </Field>
            <Field label={t("card.role")}>
              <TextInput
                value={role}
                disabled={disabled}
                maxLength={80}
                onChange={(event) => setRole(event.target.value)}
                onBlur={() => commit({ role: role.trim() || undefined })}
              />
            </Field>
            <Field
              label={t("card.instructions")}
              hint={t("card.instructions_hint")}
            >
              <TextArea
                rows={8}
                value={instructions}
                disabled={disabled}
                onChange={(event) => setInstructions(event.target.value)}
                onBlur={() =>
                  commit({ instructions: instructions.trim() || undefined })
                }
              />
            </Field>
          </Stack>
        )}
      </Unfold>
    </article>
  );
}
