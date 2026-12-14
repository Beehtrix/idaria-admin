"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Field,
  Hint,
  Pane,
  Radio,
  RadioGroup,
  Select,
  Stack,
  Status,
  Switch,
  TextArea,
  TextInput,
} from "@/components/ui";

import { ConditionBuilder } from "./condition-builder";
import type { CanvasNode, StepNode } from "./designer-canvas";
import { DurationField } from "./duration-field";
import {
  CHANNELS,
  describeActionId,
  type EdgeDraft,
  type HumanDraft,
  type StepDraft,
} from "./graph";
import { KeyValueEditor } from "./key-value-editor";
import { PersonPicker } from "./person-picker";
import type { Catalogs } from "./use-catalogs";

const CUSTOM_GROUP = "__custom_group";
const USER_PRINCIPAL = "__user";

const CHANNEL_LABEL: Record<string, string> = {
  teams: "Teams",
  telegram: "Telegram",
  discord: "Discord",
  whatsapp: "WhatsApp",
};

/** Catalog value or free text. A stored value that left the catalog stays. */
function CatalogField({
  label,
  hint,
  value,
  onChange,
  options,
  placeholder,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string; mono?: boolean }[];
  placeholder?: string;
}) {
  if (options.length === 0) {
    return (
      <Field label={label} hint={hint}>
        <TextInput
          mono
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </Field>
    );
  }
  const known = value === "" || options.some((item) => item.value === value);
  return (
    <Field label={label} hint={hint}>
      <Select
        searchable
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        options={
          known ? options : [{ value, label: value, mono: true }, ...options]
        }
      />
    </Field>
  );
}

function HumanFields({
  step,
  catalogs,
  patch,
}: {
  step: StepNode;
  catalogs: Catalogs;
  patch: (human: Partial<HumanDraft>) => void;
}) {
  const t = useTranslations("workflows");
  const { human } = step.data;
  const groupList = "designer-group-list";
  const [customGroup, setCustomGroup] = useState(false);
  const isUser = human.principalKind === "user";
  const ref = human.principalRef;
  const known = catalogs.groups.some((group) => group.key === ref);
  const typing = !isUser && (customGroup || catalogs.groups.length === 0);
  const groupKeys = [
    ...catalogs.groups.map((group) => group.key),
    ...(!isUser && !typing && ref && !known ? [ref] : []),
  ];
  const principal = isUser ? USER_PRINCIPAL : typing ? CUSTOM_GROUP : ref;
  const members = isUser
    ? ""
    : (catalogs.groups.find((group) => group.key === ref)?.members ?? []).join(
        ", ",
      );
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-12">
        <Field label={t("designer.principal")} hint={members || undefined}>
          <Select
            value={principal}
            placeholder={t("designer.principal_pick")}
            onChange={(next: string) => {
              setCustomGroup(next === CUSTOM_GROUP);
              if (next === USER_PRINCIPAL) {
                patch({ principalKind: "user", principalRef: "" });
              } else if (next === CUSTOM_GROUP) {
                patch({ principalKind: "group", principalRef: "" });
              } else {
                patch({ principalKind: "group", principalRef: next });
              }
            }}
            options={[
              ...groupKeys.map((key) => ({
                value: key,
                label: t("designer.principal_group_value", { key }),
              })),
              { value: CUSTOM_GROUP, label: t("designer.principal_custom") },
              { value: USER_PRINCIPAL, label: t("designer.principal_user") },
            ]}
          />
        </Field>
        <Field label={t("designer.channel")}>
          <Select
            value={human.channel}
            onChange={(channel) => patch({ channel })}
            options={[
              ...(CHANNELS.includes(human.channel)
                ? []
                : [{ value: human.channel, label: human.channel }]),
              ...CHANNELS.map((channel) => ({
                value: channel,
                label: CHANNEL_LABEL[channel] ?? channel,
              })),
            ]}
          />
        </Field>
      </div>
      {typing && (
        <Field label={t("designer.principal_group")}>
          <TextInput
            mono
            list={groupList}
            placeholder="approver.release"
            value={human.principalRef}
            onChange={(event) => patch({ principalRef: event.target.value })}
          />
        </Field>
      )}
      {isUser && (
        <Field label={t("designer.principal_user")}>
          <PersonPicker
            value={human.principalRef}
            channel={human.channel}
            onChange={(principalRef, candidate) =>
              patch({
                principalRef,
                ...(candidate ? { channel: candidate.channelType } : {}),
              })
            }
          />
        </Field>
      )}
      <datalist id={groupList}>
        {catalogs.groups.map((group) => (
          <option key={group.key} value={group.key}>
            {group.label}
          </option>
        ))}
      </datalist>
      <Field label={t("designer.message")}>
        <TextArea
          rows={3}
          value={human.message}
          onChange={(event) => patch({ message: event.target.value })}
        />
      </Field>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-12">
        <DurationField
          label={t("designer.reminder")}
          value={human.reminderInterval}
          onChange={(reminderInterval) => patch({ reminderInterval })}
        />
        <DurationField
          label={t("designer.deadline")}
          value={human.deadline}
          onChange={(deadline) => patch({ deadline })}
        />
      </div>
      <RadioGroup
        gap={8}
        label={t("designer.quorum")}
        value={human.quorum}
        onChange={(quorum) => patch({ quorum: quorum as HumanDraft["quorum"] })}
      >
        <Radio value="any" label={t("designer.quorum_any")} />
        <Radio value="all" label={t("designer.quorum_all")} />
      </RadioGroup>
      <Switch
        checked={human.strictApproval}
        onChange={(strictApproval) => patch({ strictApproval })}
        label={t("designer.strict")}
        description={t("designer.strict_hint")}
      />
    </>
  );
}

export type InspectorProps = {
  step: StepNode | null;
  edge: EdgeDraft | null;
  edges: readonly EdgeDraft[];
  nodes: readonly CanvasNode[];
  catalogs: Catalogs;
  onPatch: (nodeId: string, patch: Partial<StepDraft>) => void;
  onRename: (nodeId: string, stepId: string) => void;
  onEntry: (nodeId: string) => void;
  onGuard: (edgeId: string, guard: string) => void;
  onDelete: () => void;
};

export function DesignerInspector({
  step,
  edge,
  edges,
  nodes,
  catalogs,
  onPatch,
  onRename,
  onEntry,
  onGuard,
  onDelete,
}: InspectorProps) {
  const t = useTranslations("workflows");
  const stepName = (nodeId: string) => {
    const node = nodes.find((item) => item.id === nodeId);
    return node?.type === "step" ? node.data.stepId : nodeId;
  };

  if (edge) {
    return (
      <Pane title={t("designer.transition")} pad={16} gap={16}>
        <Stack>
          <code className="font-mono text-13 text-text">
            {edge.id} · {stepName(edge.source)} → {stepName(edge.target)}
          </code>
          <ConditionBuilder
            key={edge.id}
            label={t("designer.guard")}
            value={edge.guard}
            onChange={(guard) => onGuard(edge.id, guard)}
          />
          <Hint>{t("designer.guard_hint")}</Hint>
          <Button size={32} variant="danger" onClick={onDelete}>
            {t("designer.delete_selection")}
          </Button>
        </Stack>
      </Pane>
    );
  }

  if (!step) {
    return (
      <Pane title={t("designer.inspector_title")} pad={16}>
        <Hint>{t("designer.inspector_empty")}</Hint>
      </Pane>
    );
  }

  const { data } = step;
  const outgoing = edges.filter((item) => item.source === step.id);
  const patch = (next: Partial<StepDraft>) => onPatch(step.id, next);

  return (
    <Pane
      title={t("designer.step_title", {
        kind: t(`designer.kind_${data.kind}`),
      })}
      pad={16}
      gap={16}
    >
      <Stack>
        <Field label={t("designer.step_id")}>
          <TextInput
            mono
            value={data.stepId}
            onChange={(event) => onRename(step.id, event.target.value)}
          />
        </Field>
        {data.kind === "agent" && (
          <>
            <CatalogField
              label={t("designer.agent")}
              hint={t("designer.agent_hint")}
              placeholder={t("designer.agent_pick")}
              value={data.agentId}
              onChange={(agentId) => patch({ agentId })}
              options={catalogs.agents.map((agent) => ({
                value: agent.slug,
                label: `${agent.name} (${agent.slug})`,
              }))}
            />
            <Field
              label={t("designer.prompt")}
              hint={t("designer.prompt_hint")}
            >
              <TextArea
                rows={4}
                value={data.prompt}
                onChange={(event) => patch({ prompt: event.target.value })}
              />
            </Field>
          </>
        )}
        {data.kind === "action" && (
          <>
            <CatalogField
              label={t("designer.action")}
              hint={t("designer.action_hint")}
              placeholder={t("designer.action_pick")}
              value={data.actionId}
              onChange={(actionId) => patch({ actionId })}
              options={catalogs.actions.map((action) => {
                const { label, isMcp } = describeActionId(action);
                return {
                  value: action,
                  label: isMcp ? `${label} · ${t("designer.mcp")}` : label,
                  mono: true,
                };
              })}
            />
            <KeyValueEditor
              key={step.id}
              label={t("designer.input")}
              value={data.input}
              onChange={(input) => patch({ input })}
            />
          </>
        )}
        {data.kind === "human" && (
          <HumanFields
            step={step}
            catalogs={catalogs}
            patch={(human) => patch({ human: { ...data.human, ...human } })}
          />
        )}
        {data.kind === "timer" && (
          <Status tone="rest">{t("designer.timer_note")}</Status>
        )}
        <Field
          label={t("designer.fallback")}
          hint={t("designer.fallback_hint")}
        >
          <Select
            value={data.fallbackTransitionId}
            onChange={(fallbackTransitionId) => patch({ fallbackTransitionId })}
            placeholder={t("designer.fallback_none")}
            options={[
              { value: "", label: t("designer.fallback_none") },
              ...outgoing.map((item) => ({
                value: item.id,
                label: `${item.id} → ${stepName(item.target)}`,
                mono: true,
              })),
            ]}
          />
        </Field>
        <ConditionBuilder
          key={`post-${step.id}`}
          label={t("designer.postcondition")}
          value={data.postcondition}
          onChange={(postcondition) => patch({ postcondition })}
        />
        <Switch
          checked={data.isEntry}
          disabled={data.isEntry}
          onChange={() => onEntry(step.id)}
          label={t("designer.entry_step")}
          description={t("designer.entry_hint")}
        />
        <Button size={32} variant="danger" onClick={onDelete}>
          {t("designer.delete_selection")}
        </Button>
      </Stack>
    </Pane>
  );
}
