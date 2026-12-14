"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  Modal,
  Select,
  Stack,
  Switch,
  TextInput,
  TextLink,
} from "@/components/ui";
import {
  type ConductorTemplate,
  type ConductorTemplateSlot,
  type ConductorTemplateSlotMapping,
  instantiateConductorTemplate,
  resolveConductorTemplate,
  resolveConductorText,
} from "@/lib/core/api";

import { apiCode, errorBody } from "./api";
import { CHANNELS, storeHandoff } from "./graph";
import { PersonPicker } from "./person-picker";
import { TemplatePreview } from "./template-preview";
import type { Catalogs } from "./use-catalogs";

type SlotKind =
  "groups" | "people" | "agents" | "actions" | "events" | "channels";

const SLOT_KINDS: readonly SlotKind[] = [
  "groups",
  "people",
  "agents",
  "actions",
  "events",
  "channels",
];

export type TemplateInstantiateProps = {
  template: ConductorTemplate;
  catalogs: Catalogs;
  /** Pins a manifest version: „neu instanziieren aus vM“. */
  version?: number;
  /** Prefill from a builder proposal. */
  initialMapping?: ConductorTemplateSlotMapping;
  onCreated: () => void;
  onCancel: () => void;
  /** Leaves the dialog for the groups (groups) tab. */
  onOpenGroups: () => void;
};

export function TemplateInstantiate({
  template,
  catalogs,
  version,
  initialMapping,
  onCreated,
  onCancel,
  onOpenGroups,
}: TemplateInstantiateProps) {
  const t = useTranslations("workflows");
  const locale = useLocale();
  const router = useRouter();
  const text = (value: ConductorTemplate["name"]) =>
    resolveConductorText(value, locale);
  const eventList = useId();

  const [slug, setSlug] = useState(template.defaultSlug);
  const [name, setName] = useState(() => text(template.name));
  const [enable, setEnable] = useState(false);
  const [mapping, setMapping] = useState<
    Record<SlotKind, Record<string, string>>
  >(() => {
    const seeded: Record<SlotKind, Record<string, string>> = {
      groups: {},
      people: {},
      agents: {},
      actions: {},
      events: {},
      channels: {},
    };
    for (const slot of template.slots.channels ?? []) {
      seeded.channels[slot.key] = "teams";
    }
    for (const kind of SLOT_KINDS) {
      for (const slot of template.slots[kind] ?? []) {
        const value = initialMapping?.[kind]?.[slot.key];
        if (value?.trim()) seeded[kind][slot.key] = value;
      }
    }
    return seeded;
  });
  const [textValues, setTextValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      (template.slots.text ?? []).map((slot) => [
        slot.key,
        initialMapping?.text?.[slot.key] ?? slot.default ?? "",
      ]),
    ),
  );
  const [pending, setPending] = useState<"create" | "resolve" | null>(null);
  const [flagged, setFlagged] = useState<ReadonlySet<string>>(new Set());
  const [slugError, setSlugError] = useState(false);
  const [graphErrors, setGraphErrors] = useState<string[]>([]);
  const [failure, setFailure] = useState<unknown>(undefined);

  const declared = useMemo(
    () =>
      SLOT_KINDS.flatMap((kind) =>
        (template.slots[kind] ?? []).map((slot) => ({ kind, slot })),
      ),
    [template],
  );

  type TextSlot = NonNullable<typeof template.slots.text>[number];
  const slugEmpty = slug.trim().length === 0;
  const slotEmpty = (kind: SlotKind, slot: ConductorTemplateSlot) =>
    (mapping[kind][slot.key] ?? "").trim().length === 0;
  const textEmpty = (slot: TextSlot) =>
    (textValues[slot.key] ?? "").trim().length === 0 &&
    typeof slot.default !== "string";

  const missing = [
    ...(slugEmpty ? [t("template.slug")] : []),
    ...declared
      .filter(({ kind, slot }) => slotEmpty(kind, slot))
      .map(({ slot }) => text(slot.label)),
    ...(template.slots.text ?? [])
      .filter(textEmpty)
      .map((slot) => text(slot.label)),
  ];
  const complete = missing.length === 0;

  const scheduled = (template.graph.triggers ?? []).some(
    (trigger) => trigger.kind === "cron",
  );

  const clearErrors = () => {
    setFlagged(new Set());
    setSlugError(false);
    setGraphErrors([]);
    setFailure(undefined);
  };

  const handleFailure = (error: unknown) => {
    const body = errorBody(error);
    const code = apiCode(error);
    const missing = body["missing"];
    if (
      code === "conductor.template_slot_mapping_incomplete" &&
      Array.isArray(missing)
    ) {
      setFlagged(
        new Set(
          (missing as { kind: string; key: string }[]).map(
            (item) => `${item.kind}:${item.key}`,
          ),
        ),
      );
      return;
    }
    if (code === "conductor.slug_exists") {
      setSlugError(true);
      return;
    }
    const errors = body["errors"];
    if (code === "conductor.invalid_graph" && Array.isArray(errors)) {
      setGraphErrors(
        (errors as { message: string }[]).map((item) => item.message),
      );
      return;
    }
    setFailure(error);
  };

  const buildMapping = (): ConductorTemplateSlotMapping => {
    const result: ConductorTemplateSlotMapping = {};
    for (const kind of SLOT_KINDS) {
      if ((template.slots[kind] ?? []).length > 0) {
        result[kind] = { ...mapping[kind] };
      }
    }
    if ((template.slots.text ?? []).length > 0) {
      result.text = Object.fromEntries(
        Object.entries(textValues)
          .map(([key, value]) => [key, value.trim()] as const)
          .filter(([, value]) => value.length > 0),
      );
    }
    return result;
  };

  const create = async () => {
    setPending("create");
    clearErrors();
    await instantiateConductorTemplate(template.id, {
      slug: slug.trim(),
      name: name.trim(),
      mapping: buildMapping(),
      enable,
      ...(version !== undefined ? { version } : {}),
    })
      .then(onCreated)
      .catch(handleFailure);
    setPending(null);
  };

  const openInDesigner = async () => {
    setPending("resolve");
    clearErrors();
    await resolveConductorTemplate(template.id, buildMapping(), version)
      .then((result) => {
        storeHandoff({
          graph: result.graph,
          slug: slug.trim(),
          name: name.trim(),
          enable,
        });
        router.push("/flows/workflows/new");
        return result;
      })
      .catch(handleFailure);
    setPending(null);
  };

  const catalogOptions = (kind: SlotKind) => {
    if (kind === "groups") {
      return catalogs.groups.map((group) => ({
        value: group.key,
        label: group.label ?? group.key,
      }));
    }
    if (kind === "agents") {
      return catalogs.agents.map((agent) => ({
        value: agent.slug,
        label: agent.name,
      }));
    }
    const list = kind === "actions" ? catalogs.actions : CHANNELS;
    return list.map((value) => ({ value, label: value, mono: true }));
  };

  const setSlot = (kind: SlotKind, key: string, value: string) => {
    setMapping((current) => ({
      ...current,
      [kind]: { ...current[kind], [key]: value },
    }));
    setFlagged((current) => {
      const next = new Set(current);
      next.delete(`${kind}:${key}`);
      return next;
    });
  };

  const renderSlot = (kind: SlotKind, slot: ConductorTemplateSlot) => {
    const missing = flagged.has(`${kind}:${slot.key}`);
    if (kind === "people") {
      // A person of the directory; free text stays valid like in the designer.
      return (
        <Field
          key={slot.key}
          label={text(slot.label)}
          hint={slot.description ? text(slot.description) : undefined}
          error={missing ? t("template.slot_missing") : undefined}
        >
          <PersonPicker
            label={text(slot.label)}
            invalid={slotEmpty("people", slot)}
            value={mapping.people[slot.key] ?? ""}
            onChange={(value) => setSlot("people", slot.key, value)}
          />
        </Field>
      );
    }
    if (kind === "events") {
      // Event ids belong to the sender (ADR 0042): the catalogue only suggests.
      return (
        <Field
          key={slot.key}
          label={text(slot.label)}
          hint={slot.description ? text(slot.description) : undefined}
          error={missing ? t("template.slot_missing") : undefined}
        >
          <TextInput
            mono
            list={eventList}
            invalid={slotEmpty("events", slot)}
            placeholder={t("template.slot_event")}
            value={mapping.events[slot.key] ?? ""}
            onChange={(event) =>
              setSlot("events", slot.key, event.target.value)
            }
          />
        </Field>
      );
    }
    return (
      <Field
        key={slot.key}
        label={text(slot.label)}
        hint={slot.description ? text(slot.description) : undefined}
        error={missing ? t("template.slot_missing") : undefined}
      >
        <Select
          searchable
          invalid={slotEmpty(kind, slot)}
          placeholder={t("template.slot_pick")}
          value={mapping[kind][slot.key] ?? ""}
          onChange={(value: string) => setSlot(kind, slot.key, value)}
          options={catalogOptions(kind)}
        />
      </Field>
    );
  };

  const grid =
    "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-12";

  return (
    <Modal
      open
      width={1120}
      onClose={pending === null ? onCancel : undefined}
      title={t("template.form_title", {
        name: text(template.name),
        version: version ?? template.latestVersion ?? template.version ?? 1,
      })}
      description={text(template.description)}
      footer={
        <>
          {!complete && (
            <span className="mr-auto max-w-[60ch] self-center text-13 leading-[1.45] text-status-danger">
              {t("template.missing", { fields: missing.join(", ") })}
            </span>
          )}
          <Button
            variant="ghost"
            disabled={pending !== null}
            onClick={onCancel}
          >
            {t("button.cancel")}
          </Button>
          <Button
            loading={pending === "resolve"}
            disabled={!complete || pending !== null}
            onClick={() => void openInDesigner()}
          >
            {t("template.open_designer")}
          </Button>
          <Button
            variant="primary"
            loading={pending === "create"}
            disabled={!complete || pending !== null}
            onClick={() => void create()}
          >
            {t("template.create")}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-[minmax(0,480px)_minmax(0,1fr)] items-start gap-24 max-lg:grid-cols-1">
        <Stack gap={16}>
          <div className={grid}>
            <Field
              label={t("template.slug")}
              required
              error={slugError ? t("template.slug_exists") : undefined}
            >
              <TextInput
                mono
                invalid={slugError || slugEmpty}
                value={slug}
                onChange={(event) => {
                  setSlug(event.target.value);
                  setSlugError(false);
                }}
              />
            </Field>
            <Field label={t("template.name")}>
              <TextInput
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
          </div>
          {SLOT_KINDS.map((kind) => {
            const slots = template.slots[kind] ?? [];
            if (slots.length === 0) return null;
            return (
              <Stack key={kind} gap={8}>
                <span className="text-13 font-medium text-meta">
                  {t(`template.group_${kind}`)}
                </span>
                <div className={grid}>
                  {slots.map((slot) => renderSlot(kind, slot))}
                </div>
                {kind === "events" && (
                  <datalist id={eventList}>
                    {catalogs.events.map((event) => (
                      <option key={event} value={event} />
                    ))}
                  </datalist>
                )}
                {kind === "groups" && catalogs.groups.length === 0 && (
                  <Hint>
                    {t("template.groups_empty")}{" "}
                    <TextLink onClick={onOpenGroups}>
                      {t("template.open_groups")}
                    </TextLink>
                  </Hint>
                )}
              </Stack>
            );
          })}
          {(template.slots.text ?? []).length > 0 && (
            <Stack gap={8}>
              <span className="text-13 font-medium text-meta">
                {t("template.group_text")}
              </span>
              <div className={grid}>
                {(template.slots.text ?? []).map((slot) => {
                  const missing = flagged.has(`text:${slot.key}`);
                  return (
                    <Field
                      key={slot.key}
                      label={text(slot.label)}
                      hint={
                        slot.description ? text(slot.description) : undefined
                      }
                      error={missing ? t("template.text_missing") : undefined}
                    >
                      <TextInput
                        invalid={missing || textEmpty(slot)}
                        value={textValues[slot.key] ?? ""}
                        onChange={(event) =>
                          setTextValues((current) => ({
                            ...current,
                            [slot.key]: event.target.value,
                          }))
                        }
                      />
                    </Field>
                  );
                })}
              </div>
            </Stack>
          )}
          <Switch
            checked={enable}
            onChange={setEnable}
            label={t("template.enable")}
          />
          {enable && scheduled && (
            <InlineNotice tone="warn" title={t("template.schedule_warning")} />
          )}
          {graphErrors.length > 0 && (
            <InlineNotice tone="down" title={t("template.invalid_graph")}>
              <ul className="m-0 list-disc pl-20">
                {graphErrors.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            </InlineNotice>
          )}
          {failure !== undefined && <ErrorBlock error={failure} />}
        </Stack>
        <div className="sticky top-0 max-lg:static">
          <TemplatePreview template={template} heightClass="h-520" />
        </div>
      </div>
    </Modal>
  );
}
