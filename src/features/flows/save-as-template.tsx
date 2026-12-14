"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  Pane,
  Row,
  Skeleton,
  Stack,
  TextInput,
} from "@/components/ui";
import {
  type ConductorLocalizedText,
  type ConductorTemplate,
  type ConductorTemplateGraph,
  createConductorTemplate,
  fetchConductorTemplate,
  saveWorkflowAsTemplate,
  updateConductorTemplate,
} from "@/lib/core/api";

import { apiCode, errorBody } from "./api";
import {
  type EditableRefSlot,
  type EditableStepText,
  type EditableTextSlot,
  REF_KINDS,
  RefSlotSection,
  StepTextsSection,
  TEXT_KEY_RE,
  TEXT_TOKEN_RE,
  TextSlotSection,
} from "./save-as-template-slots";

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const textEn = (value: ConductorLocalizedText) =>
  typeof value === "string" ? value : value.en;
const textDe = (value: ConductorLocalizedText) =>
  typeof value === "string" ? "" : (value.de ?? "");

function localized(en: string, de: string): ConductorLocalizedText {
  const german = de.trim();
  return german ? { en: en.trim(), de: german } : en.trim();
}

type StepView = {
  id?: unknown;
  prompt?: unknown;
  human?: { message?: unknown } | null;
};

function stepTextFields(graph: ConductorTemplateGraph): EditableStepText[] {
  const fields: EditableStepText[] = [];
  for (const step of graph.steps as StepView[]) {
    if (typeof step?.id !== "string") continue;
    if (typeof step.prompt === "string") {
      fields.push({ stepId: step.id, field: "prompt", value: step.prompt });
    }
    if (typeof step.human?.message === "string") {
      fields.push({
        stepId: step.id,
        field: "message",
        value: step.human.message,
      });
    }
  }
  return fields;
}

function applyStepTexts(
  graph: ConductorTemplateGraph,
  fields: readonly EditableStepText[],
): ConductorTemplateGraph {
  const cloned = structuredClone(graph);
  const steps = cloned.steps as StepView[];
  for (const field of fields) {
    const step = steps.find((item) => item.id === field.stepId);
    if (field.field === "prompt" && step) step.prompt = field.value;
    if (field.field === "message" && step?.human) {
      step.human.message = field.value;
    }
  }
  return cloned;
}

type Meta = {
  id: string;
  nameEn: string;
  nameDe: string;
  descEn: string;
  descDe: string;
  useCaseEn: string;
  useCaseDe: string;
};

const META_FIELDS: readonly {
  key: keyof Meta;
  label: string;
  required?: boolean;
}[] = [
  { key: "nameEn", label: "name_en", required: true },
  { key: "nameDe", label: "name_de" },
  { key: "descEn", label: "description_en", required: true },
  { key: "descDe", label: "description_de" },
  { key: "useCaseEn", label: "use_case_en", required: true },
  { key: "useCaseDe", label: "use_case_de" },
];

export type SaveAsTemplateProps = {
  workflowSlug: string;
  templates: readonly ConductorTemplate[];
  viewer: string | null;
  viewerPending: boolean;
  onPublished: (result: { id: string; version: number }) => void;
  onCancel: () => void;
};

/**
 * The server derives a draft from the published version. The id decides the
 * outcome: free publishes v1, own publishes vN+1, anything else is taken.
 */
export function SaveAsTemplate(props: SaveAsTemplateProps) {
  const t = useTranslations("workflows");
  const { workflowSlug } = props;
  const [draft, setDraft] = useState<ConductorTemplate | null>(null);
  const [urlSteps, setUrlSteps] = useState<string[]>([]);
  const [loadFailure, setLoadFailure] = useState<unknown>(undefined);
  const [requested, setRequested] = useState(false);

  if (!requested) {
    setRequested(true);
    void saveWorkflowAsTemplate(workflowSlug)
      .then((result) => {
        setDraft(result.draft);
        setUrlSteps(result.urlInputStepIds ?? []);
        return result;
      })
      .catch((error: unknown) => setLoadFailure(error));
  }

  const title = t("save_template.title", { slug: workflowSlug });
  if (loadFailure !== undefined) {
    return (
      <Pane
        title={title}
        actions={
          <Button size={32} variant="ghost" onClick={props.onCancel}>
            {t("button.close")}
          </Button>
        }
      >
        <ErrorBlock error={loadFailure} />
      </Pane>
    );
  }
  if (!draft) {
    return (
      <Pane title={title}>
        <Skeleton height={160} />
      </Pane>
    );
  }
  return (
    <SaveAsTemplateForm
      {...props}
      draft={draft}
      urlSteps={urlSteps}
      title={title}
    />
  );
}

function SaveAsTemplateForm({
  draft,
  urlSteps,
  title,
  templates,
  viewer,
  viewerPending,
  onPublished,
  onCancel,
}: SaveAsTemplateProps & {
  draft: ConductorTemplate;
  /** Action steps whose input holds an HTTP(S) URL (ADR 0252). */
  urlSteps: readonly string[];
  title: string;
}) {
  const t = useTranslations("workflows");
  const [meta, setMeta] = useState<Meta>({
    id: draft.id,
    nameEn: textEn(draft.name),
    nameDe: textDe(draft.name),
    descEn: textEn(draft.description),
    descDe: textDe(draft.description),
    useCaseEn: textEn(draft.useCase),
    useCaseDe: textDe(draft.useCase),
  });
  const [refSlots, setRefSlots] = useState<EditableRefSlot[]>(() =>
    REF_KINDS.flatMap((kind) =>
      (draft.slots[kind] ?? []).map((slot) => ({
        kind,
        key: slot.key,
        originalRef: textEn(slot.label),
        labelEn: textEn(slot.label),
        labelDe: textDe(slot.label),
      })),
    ),
  );
  const [textSlots, setTextSlots] = useState<EditableTextSlot[]>([]);
  const [stepTexts, setStepTexts] = useState(() => stepTextFields(draft.graph));
  const [pending, setPending] = useState(false);
  const [raceOwned, setRaceOwned] = useState<ConductorTemplate | null>(null);
  const [idTaken, setIdTaken] = useState(false);
  const [manifestErrors, setManifestErrors] = useState<string[]>([]);
  const [failure, setFailure] = useState<unknown>(undefined);

  const id = meta.id.trim();
  const existing =
    raceOwned?.id === id ? raceOwned : templates.find((item) => item.id === id);

  const mode = useMemo(() => {
    if (!existing) return { kind: "create" as const };
    if (existing.source === "user") {
      if (viewer !== null && existing.createdBy === viewer) {
        if (existing.status === "pending") {
          return { kind: "review" as const };
        }
        const next = (existing.latestVersion ?? existing.version ?? 1) + 1;
        return { kind: "version" as const, next };
      }
      if (viewer === null && viewerPending) {
        return { kind: "pending" as const };
      }
    }
    return { kind: "taken" as const };
  }, [existing, viewer, viewerPending]);

  const idInvalid = id.length > 0 && !ID_RE.test(id);
  const enMissing =
    !meta.nameEn.trim() ||
    !meta.descEn.trim() ||
    !meta.useCaseEn.trim() ||
    refSlots.some((slot) => !slot.labelEn.trim()) ||
    textSlots.some((slot) => !slot.labelEn.trim());
  const keys = textSlots.map((slot) => slot.key.trim());
  const keysInvalid =
    keys.some((key) => !TEXT_KEY_RE.test(key)) ||
    new Set(keys).size !== keys.length;
  const validKeys = [...new Set(keys.filter((key) => TEXT_KEY_RE.test(key)))];
  const placed = new Set(
    stepTexts.flatMap((field) =>
      [...field.value.matchAll(TEXT_TOKEN_RE)].map((match) => match[1]),
    ),
  );
  const unplaced = validKeys.some((key) => !placed.has(key));

  const blocked =
    pending ||
    !id ||
    idInvalid ||
    enMissing ||
    keysInvalid ||
    unplaced ||
    mode.kind === "taken" ||
    mode.kind === "pending" ||
    mode.kind === "review";

  const buildManifest = (): ConductorTemplate => {
    const slots: ConductorTemplate["slots"] = {};
    for (const kind of REF_KINDS) {
      const declared = refSlots.filter((slot) => slot.kind === kind);
      if (declared.length > 0) {
        slots[kind] = declared.map((slot) => ({
          key: slot.key,
          label: localized(slot.labelEn, slot.labelDe),
        }));
      }
    }
    if (textSlots.length > 0) {
      slots.text = textSlots.map((slot) => ({
        key: slot.key.trim(),
        label: localized(slot.labelEn, slot.labelDe),
        ...(slot.defaultValue.trim() ? { default: slot.defaultValue } : {}),
      }));
    }
    return {
      id,
      name: localized(meta.nameEn, meta.nameDe),
      description: localized(meta.descEn, meta.descDe),
      useCase: localized(meta.useCaseEn, meta.useCaseDe),
      defaultSlug: draft.defaultSlug,
      graph: applyStepTexts(draft.graph, stepTexts),
      slots,
    };
  };

  const handleFailure = async (error: unknown) => {
    const code = apiCode(error);
    if (code === "conductor.template_id_exists") {
      // The id appeared since the catalog loaded: maybe it is our own.
      await fetchConductorTemplate(id)
        .then(({ template }) => {
          const own =
            template.source === "user" &&
            ((viewer !== null && template.createdBy === viewer) ||
              (viewer === null && viewerPending));
          if (own) setRaceOwned(template);
          else setIdTaken(true);
          return template;
        })
        .catch(() => setIdTaken(true));
      return;
    }
    const errors = errorBody(error)["errors"];
    if (code === "conductor.template_invalid" && Array.isArray(errors)) {
      setManifestErrors(
        (errors as { message: string }[]).map((item) => item.message),
      );
      return;
    }
    setFailure(error);
  };

  const publish = async () => {
    setPending(true);
    setIdTaken(false);
    setManifestErrors([]);
    setFailure(undefined);
    const manifest = buildManifest();
    const request =
      mode.kind === "version"
        ? updateConductorTemplate(id, manifest).then((result) => ({
            id,
            version: result.template.latestVersion ?? mode.next,
          }))
        : createConductorTemplate(manifest).then((result) => ({
            id,
            version: result.template.version ?? 1,
          }));
    await request.then(onPublished).catch(handleFailure);
    setPending(false);
  };

  const taken = mode.kind === "taken" || idTaken;
  const publishLabel =
    mode.kind === "version"
      ? t("save_template.publish_version", { version: mode.next })
      : t("save_template.publish");

  return (
    <Pane title={title} description={t("save_template.hint")}>
      <Stack gap={16}>
        <Field
          label={t("save_template.id")}
          required
          hint={
            mode.kind === "pending" ? t("save_template.checking") : undefined
          }
          error={
            idInvalid
              ? t("save_template.id_invalid")
              : taken
                ? t("save_template.id_taken")
                : mode.kind === "review"
                  ? t("save_template.id_in_review")
                  : undefined
          }
        >
          <TextInput
            mono
            className="w-300"
            invalid={idInvalid || taken}
            value={meta.id}
            onChange={(event) => {
              setMeta({ ...meta, id: event.target.value });
              setIdTaken(false);
            }}
          />
        </Field>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-12">
          {META_FIELDS.map((field) => (
            <Field
              key={field.key}
              label={t(`save_template.${field.label}`)}
              required={field.required}
            >
              <TextInput
                value={meta[field.key]}
                onChange={(event) =>
                  setMeta({ ...meta, [field.key]: event.target.value })
                }
              />
            </Field>
          ))}
        </div>
        <RefSlotSection
          slots={refSlots}
          onPatch={(index, patch) =>
            setRefSlots((slots) =>
              slots.map((slot, position) =>
                position === index ? { ...slot, ...patch } : slot,
              ),
            )
          }
        />
        <TextSlotSection
          slots={textSlots}
          onPatch={(index, patch) =>
            setTextSlots((slots) =>
              slots.map((slot, position) =>
                position === index ? { ...slot, ...patch } : slot,
              ),
            )
          }
          onAdd={() =>
            setTextSlots((slots) => [
              ...slots,
              { key: "", labelEn: "", labelDe: "", defaultValue: "" },
            ])
          }
          onRemove={(index) =>
            setTextSlots((slots) =>
              slots.filter((_slot, position) => position !== index),
            )
          }
        />
        {textSlots.length > 0 && (
          <StepTextsSection
            fields={stepTexts}
            tokenKeys={validKeys}
            onChange={(index, value) =>
              setStepTexts((fields) =>
                fields.map((field, position) =>
                  position === index ? { ...field, value } : field,
                ),
              )
            }
            onInsert={(index, key) =>
              setStepTexts((fields) =>
                fields.map((field, position) => {
                  if (position !== index) return field;
                  const gap =
                    !field.value || field.value.endsWith(" ") ? "" : " ";
                  return {
                    ...field,
                    value: `${field.value}${gap}slot:text:${key}`,
                  };
                }),
              )
            }
          />
        )}
        {mode.kind === "version" && (
          <InlineNotice tone="warn" title={t("save_template.version_note")} />
        )}
        {enMissing && <Hint>{t("save_template.en_required")}</Hint>}
        {unplaced && <Hint>{t("save_template.text_unplaced")}</Hint>}
        {manifestErrors.length > 0 && (
          <InlineNotice tone="down" title={t("save_template.invalid")}>
            <ul className="m-0 list-disc pl-20">
              {manifestErrors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </InlineNotice>
        )}
        {failure !== undefined && <ErrorBlock error={failure} />}
        <Row gap={8}>
          {urlSteps.length > 0 ? (
            <ConfirmAction
              level={2}
              tone="warn"
              title={t("save_template.url_confirm_title")}
              confirmLabel={publishLabel}
              confirmVariant="primary"
              acknowledgeLabel={t("save_template.url_confirm_acknowledge")}
              onConfirm={publish}
              trigger={({ start }) => (
                <Button
                  variant="primary"
                  loading={pending}
                  disabled={blocked}
                  onClick={start}
                >
                  {publishLabel}
                </Button>
              )}
            >
              <Stack gap={8}>
                <p className="m-0 text-14 leading-[1.5] text-text">
                  {t("save_template.url_confirm_body", {
                    count: urlSteps.length,
                  })}
                </p>
                <Row gap={8}>
                  {urlSteps.map((stepId) => (
                    <Code key={stepId} size={13} color="text">
                      {stepId}
                    </Code>
                  ))}
                </Row>
              </Stack>
            </ConfirmAction>
          ) : (
            <Button
              variant="primary"
              loading={pending}
              disabled={blocked}
              onClick={() => void publish()}
            >
              {publishLabel}
            </Button>
          )}
          <Button variant="ghost" disabled={pending} onClick={onCancel}>
            {t("button.cancel")}
          </Button>
        </Row>
      </Stack>
    </Pane>
  );
}
