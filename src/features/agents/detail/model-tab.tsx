"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  Pane,
  Radio,
  RadioGroup,
  Row,
  Select,
  Skeleton,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import {
  getAgentModelPolicy,
  isModelRef,
  type ModelPolicy,
  type ModelPolicyDto,
  type ModelPolicyEffort,
  type ModelRef,
  setAgentModelPolicy,
} from "@/lib/core/agents";
import { listBuilderModels } from "@/lib/core/api";
import type { BuilderProviderGroup } from "@/lib/core/builder-types";
import { useResource } from "@/lib/use-resource";

import { refLabel } from "../shared/agent-format";
import { useErrorText } from "../shared/use-error-text";
import { isRevisionConflict } from "./agent-errors";
import { FastLanePane } from "./fast-lane-pane";
import { ModelRoutingPane } from "./model-routing-pane";
import { useReportUnsaved } from "./unsaved-guard";
import { UploadIngestPane } from "./upload-ingest-pane";
import {
  RevisionConflictNotice,
  useAgentErrorText,
} from "./use-agent-error-text";

type Slot = "primary" | "fallback";
const NO_EFFORT = "__default";

function SlotEditor({
  slot,
  value,
  providers,
  effective,
  disabled,
  onChange,
}: {
  slot: Slot;
  value: ModelPolicy["fallback"];
  providers: readonly BuilderProviderGroup[];
  effective: string | null;
  disabled: boolean;
  onChange: (next: ModelPolicy["fallback"]) => void;
}) {
  const t = useTranslations("agents");
  const ref = isModelRef(value) ? value : undefined;
  const mode = ref ? "ref" : value === "none" ? "none" : "auto";
  const group = ref ? providers.find((p) => p.id === ref.provider) : undefined;
  const model = ref
    ? group?.models.find((item) => item.model_id === ref.model)
    : undefined;
  const efforts = model?.effort_levels ?? [];
  const first = providers.find((p) => p.usable) ?? providers[0];

  function toRef(
    provider: string,
    modelId?: string,
    effort?: string,
  ): ModelRef {
    const target = providers.find((p) => p.id === provider);
    const chosen =
      (modelId && target?.models.find((m) => m.model_id === modelId)) ||
      target?.models[0];
    const levels = chosen?.effort_levels ?? [];
    return {
      provider,
      model: chosen?.model_id ?? modelId ?? "",
      ...(effort && levels.includes(effort)
        ? { effort: effort as ModelPolicyEffort }
        : {}),
    };
  }

  return (
    <Stack>
      <RadioGroup
        label={t(`model_policy.${slot}.label`)}
        value={mode}
        onChange={(next) => {
          if (next === "auto") onChange("auto");
          else if (next === "none") onChange("none");
          else if (first) onChange(toRef(first.id));
        }}
      >
        <Radio
          value="auto"
          disabled={disabled}
          label={t("model_policy.auto")}
          description={
            effective
              ? t("model_policy.auto_resolves", { model: effective })
              : t("model_policy.auto_unknown")
          }
        />
        {slot === "fallback" && (
          <Radio
            value="none"
            disabled={disabled}
            label={t("model_policy.none")}
            description={t("model_policy.none_hint")}
          />
        )}
        <Radio
          value="ref"
          disabled={disabled || providers.length === 0}
          label={t("model_policy.specific")}
        />
      </RadioGroup>
      {ref && (
        <Stack gap={8}>
          <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-10">
            <Field label={t("model_policy.provider_label")}>
              <Select
                value={ref.provider}
                disabled={disabled}
                options={providers.map((provider) => ({
                  value: provider.id,
                  label: provider.usable
                    ? provider.id
                    : t("model_policy.provider_no_key", {
                        provider: provider.id,
                      }),
                  disabled: !provider.usable,
                }))}
                onChange={(provider) => onChange(toRef(provider))}
              />
            </Field>
            <Field label={t("model_policy.model_label")}>
              <Select
                value={ref.model}
                disabled={disabled}
                searchable
                options={(group?.models ?? []).map((item) => ({
                  value: item.model_id,
                  label: item.label,
                  description: item.model_id,
                }))}
                onChange={(next) =>
                  onChange(toRef(ref.provider, next, ref.effort))
                }
              />
            </Field>
            {efforts.length > 0 && (
              <Field label={t("model_policy.effort_label")}>
                <Select
                  value={ref.effort ?? NO_EFFORT}
                  disabled={disabled}
                  options={[
                    {
                      value: NO_EFFORT,
                      label: t("model_policy.effort_default"),
                    },
                    ...efforts.map((level) => ({
                      value: level,
                      // Levels come from the model catalogue; a new one shows raw.
                      label: t.has(`model_policy.effort.${level}`)
                        ? t(`model_policy.effort.${level}`)
                        : level,
                    })),
                  ]}
                  onChange={(next) =>
                    onChange(
                      toRef(
                        ref.provider,
                        ref.model,
                        next === NO_EFFORT ? undefined : next,
                      ),
                    )
                  }
                />
              </Field>
            )}
          </div>
          {group && !group.usable && (
            <TextLink href="/system/llm" icon="arrow-right">
              {t("model_policy.configure_provider")}
            </TextLink>
          )}
        </Stack>
      )}
    </Stack>
  );
}

function Form({
  slug,
  loaded,
  providers,
  reload,
}: {
  slug: string;
  loaded: ModelPolicyDto;
  providers: readonly BuilderProviderGroup[];
  reload: () => Promise<void>;
}) {
  const t = useTranslations("agents");
  const errorText = useAgentErrorText();
  const [draft, setDraft] = useState(loaded.policy);
  const [revision, setRevision] = useState(loaded.revision);
  const [conflict, setConflict] = useState(false);
  const [saved, setSaved] = useState(loaded.policy);
  const [vision, setVision] = useState(loaded.vision);
  const [deferred, setDeferred] = useState(loaded.deferredProvider);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  useReportUnsaved("model-policy", dirty);
  const bothRefs = isModelRef(draft.primary) && isModelRef(draft.fallback);
  const sameProvider =
    bothRefs &&
    (draft.primary as ModelRef).provider ===
      (draft.fallback as ModelRef).provider;
  const sameRef =
    sameProvider &&
    (draft.primary as ModelRef).model === (draft.fallback as ModelRef).model;

  const summary = useMemo(() => {
    const auto = t("model_policy.summary_auto", {
      model: loaded.effectiveModel ?? "?",
    });
    const primary = isModelRef(draft.primary) ? refLabel(draft.primary) : auto;
    if (draft.fallback === "none") {
      return t("model_policy.summary_no_fallback", { primary });
    }
    return t("model_policy.summary_with_fallback", {
      primary,
      fallback: isModelRef(draft.fallback) ? refLabel(draft.fallback) : auto,
    });
  }, [draft, loaded.effectiveModel, t]);

  async function save() {
    setBusy(true);
    setError(null);
    setConflict(false);
    await setAgentModelPolicy(slug, draft, revision)
      .then(async (result) => {
        setRevision(result.revision);
        setSaved(result.policy);
        setDraft(result.policy);
        setVision(result.vision);
        setDeferred(result.deferredProvider);
        await reload();
      })
      .catch((cause: unknown) => {
        setConflict(isRevisionConflict(cause));
        setError(errorText(cause));
      });
    setBusy(false);
  }

  return (
    <Pane
      title={t("model_policy.heading")}
      description={summary}
      pad={20}
      gap={16}
    >
      <Stack gap={16}>
        <Hint>{t("model_policy.hint")}</Hint>
        <div className="grid grid-cols-1 items-start gap-24 min-[1440px]:grid-cols-2">
          <SlotEditor
            slot="primary"
            value={draft.primary}
            providers={providers}
            effective={loaded.effectiveModel}
            disabled={busy}
            onChange={(next) =>
              setDraft((current) => ({
                ...current,
                primary: next as ModelPolicy["primary"],
              }))
            }
          />
          <SlotEditor
            slot="fallback"
            value={draft.fallback}
            providers={providers}
            effective={loaded.effectiveModel}
            disabled={busy}
            onChange={(fallback) =>
              setDraft((current) => ({ ...current, fallback }))
            }
          />
        </div>
        {sameRef && (
          <InlineNotice tone="down" title={t("model_policy.same_ref")} />
        )}
        {sameProvider && !sameRef && (
          <InlineNotice tone="warn" title={t("model_policy.same_provider")} />
        )}
        {deferred && (
          <InlineNotice
            tone="warn"
            title={t("model_policy.deferred", {
              provider: deferred,
              active: loaded.activeProvider ?? "",
            })}
          />
        )}
        {vision.fallback === false && (
          <InlineNotice
            tone="warn"
            title={t("model_policy.fallback_no_vision")}
          />
        )}
        {vision.primary === false && (
          <InlineNotice
            tone="warn"
            title={t("model_policy.primary_no_vision")}
          />
        )}
        {conflict && (
          <RevisionConflictNotice
            onReload={() => {
              setConflict(false);
              setError(null);
              void reload();
            }}
          />
        )}
        {error && !conflict && <ErrorBlock what={error} />}
        <Row>
          <Button
            variant="primary"
            disabled={!dirty || sameRef}
            loading={busy}
            onClick={() => void save()}
          >
            {t("model_policy.save")}
          </Button>
          {dirty ? (
            <Status tone="warn">{t("status.unsaved", { count: 1 })}</Status>
          ) : (
            <Hint>{t("model_policy.unchanged")}</Hint>
          )}
        </Row>
      </Stack>
    </Pane>
  );
}

export function ModelTab({
  slug,
  moderator = false,
}: {
  slug: string;
  /** A moderator has no fast lane (spec 2043 §2.3); like the old page it
   *  shows the model policy only. */
  moderator?: boolean;
}) {
  const t = useTranslations("agents");
  const errorText = useErrorText();
  const policy = useResource(() => getAgentModelPolicy(slug), [slug]);
  const models = useResource(() => listBuilderModels(), []);

  const providers = useMemo<BuilderProviderGroup[]>(() => {
    if (models.data?.providers) return models.data.providers;
    const grouped = new Map<string, BuilderProviderGroup["models"]>();
    for (const model of models.data?.models ?? []) {
      grouped.set(model.provider, [
        ...(grouped.get(model.provider) ?? []),
        model,
      ]);
    }
    return [...grouped.entries()].map(([id, list]) => ({
      id,
      usable: true,
      active: false,
      models: list,
    }));
  }, [models.data]);

  if (policy.error !== undefined && !policy.data) {
    return (
      <ErrorBlock
        title={t("model_policy.heading")}
        what={errorText(policy.error)}
        error={policy.error}
        onRetry={() => void policy.reload()}
      />
    );
  }
  if (!policy.data || models.loading) return <Skeleton height={320} />;
  return (
    <Stack gap={16}>
      {models.error !== undefined && (
        <InlineNotice tone="warn" title={t("model.catalog_unavailable")} />
      )}
      <Form
        key={`${slug}:${String(policy.data.revision)}`}
        slug={slug}
        loaded={policy.data}
        providers={providers}
        reload={policy.reload}
      />
      {!moderator && <ModelRoutingPane slug={slug} />}
      {!moderator && <FastLanePane slug={slug} />}
      <UploadIngestPane slug={slug} />
    </Stack>
  );
}
