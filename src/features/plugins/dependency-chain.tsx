"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useRef, useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Hint,
  Modal,
  ProcessChain,
  type ProcessStep,
  Radio,
  RadioGroup,
  Row,
  Stack,
  Status,
} from "@/components/ui";
import {
  cancelInstallJob,
  configureInstallJob,
  createInstallJob,
  installFromSource,
} from "@/lib/core/api";
import { serverErrorMessage } from "@/lib/core/api-error-message";
import type {
  CapabilityProviderRef,
  InstallChainResolution,
  InstallJob,
  InstallSetupField,
  UnresolvedCapabilityEntry,
} from "@/lib/core/store-types";

import {
  configureRefusal,
  confirmInstallRefusal,
  type InstallConfirmations,
  type InstallRefusal,
  pendingRefusal,
} from "./install-confirm";
import {
  InstallRefusalBody,
  useRefusalConfirmLabel,
  useRefusalTitle,
} from "./install-confirm-body";
import { useKeptDataErrorText } from "./kept-data-confirm-body";
import { usePluginKindLabel } from "./kind-label";
import { pluginDataHref } from "./plugin-data/plugin-data-paths";
import { OkNotice } from "./plugin-text";
import {
  extractValues,
  initialDraft,
  installableFields,
  type SetupDraft,
  type SetupErrors,
  SetupForm,
  validateDraft,
} from "./setup-form";

type Selection = {
  capability: string;
  providerId: string | null;
  candidates: CapabilityProviderRef[];
};

type ChainStep = {
  pluginId: string;
  label: string;
  fromSource?: { version: string; update: boolean };
};

type Phase =
  | { kind: "review" }
  | {
      kind: "installing";
      steps: ChainStep[];
      index: number;
      form: InstallSetupField[] | null;
    }
  | {
      kind: "confirm";
      steps: ChainStep[];
      index: number;
      refusal: InstallRefusal;
    }
  | { kind: "success"; notRunning: string[] }
  | { kind: "error"; message: string };

function defaultProvider(entry: UnresolvedCapabilityEntry): string | null {
  if (entry.providers.length === 0) return null;
  if (entry.providers.length === 1) return entry.providers[0]?.id ?? null;
  const installed = entry.providers.find((item) => item.already_installed);
  return installed?.id ?? entry.providers[0]?.id ?? null;
}

function describe(error: unknown): string {
  return (
    serverErrorMessage(error) ??
    (error instanceof Error ? error.message : String(error))
  );
}

function ProviderNote({
  candidate,
  only,
}: {
  candidate: CapabilityProviderRef;
  only: boolean;
}) {
  const t = useTranslations("plugins");
  const kindLabel = usePluginKindLabel();
  const notes = [
    only ? t("chain.recommended") : null,
    candidate.update_from !== undefined
      ? t("chain.update_from", {
          from: candidate.update_from,
          to: candidate.version,
        })
      : candidate.already_installed && candidate.active
        ? t("chain.active")
        : candidate.already_installed
          ? t("chain.installed_inactive")
          : candidate.origin === "plugin_source"
            ? t("chain.from_source")
            : null,
    kindLabel(candidate.kind),
  ].filter(Boolean);
  return (
    <>
      {candidate.version} · {notes.join(" · ")} ·{" "}
      <Code size={12} color="meta">
        {candidate.id}
      </Code>
    </>
  );
}

/** Installs what a plugin needs, deepest first, the target last. */
export function DependencyChain({
  targetId,
  targetName,
  resolution,
  onClose,
}: {
  targetId: string;
  targetName: string;
  resolution: InstallChainResolution;
  onClose: () => void;
}) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const [selections, setSelections] = useState<Selection[]>(() =>
    resolution.available_providers.map((entry) => ({
      capability: entry.capability,
      providerId: defaultProvider(entry),
      candidates: entry.providers,
    })),
  );
  const [phase, setPhase] = useState<Phase>({ kind: "review" });
  const [draft, setDraft] = useState<SetupDraft>({});
  const [errors, setErrors] = useState<SetupErrors>({});
  const resolver = useRef<((values: Record<string, unknown>) => void) | null>(
    null,
  );
  const confirmResolver = useRef<((confirmed: boolean) => void) | null>(null);
  const refusalTitle = useRefusalTitle();
  const refusalConfirmLabel = useRefusalConfirmLabel();
  const keptDataError = useKeptDataErrorText();

  const allChosen = selections.every((entry) => entry.providerId !== null);

  const planSteps = (): ChainStep[] => {
    const steps: ChainStep[] = selections.map((selection) => {
      const id = selection.providerId as string;
      const candidate = selection.candidates.find((item) => item.id === id);
      return {
        pluginId: id,
        label: `${candidate?.name ?? id} (${selection.capability})`,
        ...(candidate?.origin === "plugin_source"
          ? {
              fromSource: {
                version: candidate.version,
                update: candidate.update_from !== undefined,
              },
            }
          : {}),
      };
    });
    return [...steps, { pluginId: targetId, label: targetName }];
  };

  /** Asks the administrator; the confirmations to retry with, or throws. */
  const askConfirm = async (
    steps: ChainStep[],
    index: number,
    refusal: InstallRefusal,
    given: InstallConfirmations,
  ): Promise<InstallConfirmations> => {
    const step = steps[index] as ChainStep;
    const confirmed = await new Promise<boolean>((resolve) => {
      confirmResolver.current = resolve;
      setPhase({ kind: "confirm", steps, index, refusal });
    });
    if (!confirmed) {
      throw new Error(t("chain.step_not_confirmed", { label: step.label }));
    }
    setPhase({ kind: "installing", steps, index, form: null });
    return confirmInstallRefusal(refusal, given);
  };

  /**
   * Creates the install job. An blueprint, a system function or kept data of
   * an earlier installation (ADR 0441) goes on only with an explicit
   * confirmation: ask here instead of failing the chain. The kernel asks one
   * at a time, so every confirmation given rides along on the next try.
   */
  const createStepJob = async (
    steps: ChainStep[],
    index: number,
    given: InstallConfirmations = {},
  ): Promise<{ job: InstallJob; given: InstallConfirmations }> => {
    const step = steps[index] as ChainStep;
    return createInstallJob(step.pluginId, given)
      .then(({ job }) => ({ job, given }))
      .catch(async (cause: unknown) => {
        const refusal = pendingRefusal(cause, given);
        if (!refusal) throw cause;
        const next = await askConfirm(steps, index, refusal, given);
        return createStepJob(steps, index, next);
      });
  };

  /**
   * Configures the job. ADR 0441: configure checks for kept data again and
   * cancels the job when it finds some; ask, then configure a new job with
   * the same values.
   */
  const configureStepJob = async (
    steps: ChainStep[],
    index: number,
    created: { job: InstallJob; given: InstallConfirmations },
    values: Record<string, unknown>,
  ): Promise<InstallJob> =>
    configureInstallJob(created.job.id, values)
      .then(({ job }) => job)
      .catch(async (cause: unknown) => {
        const refusal = configureRefusal(cause, created.given);
        if (!refusal) throw cause;
        const next = await askConfirm(steps, index, refusal, created.given);
        const again = await createStepJob(steps, index, next);
        return configureStepJob(steps, index, again, values);
      });

  const answerConfirm = (confirmed: boolean) => {
    const resolve = confirmResolver.current;
    confirmResolver.current = null;
    resolve?.(confirmed);
  };

  /** Returns a failure message, `null` when the step left the plugin installed. */
  const runStep = async (
    steps: ChainStep[],
    index: number,
    notRunning: string[],
  ): Promise<string | null> => {
    const step = steps[index] as ChainStep;
    setPhase({ kind: "installing", steps, index, form: null });
    if (step.fromSource) {
      const ingested = await installFromSource(
        step.pluginId,
        step.fromSource.version,
      );
      if (ingested.activation_error) {
        return t("chain.step_activation_failed", {
          label: step.label,
          error: ingested.activation_error,
        });
      }
      if (step.fromSource.update) {
        return ingested.activated
          ? null
          : t("chain.step_updated_not_started", { label: step.label });
      }
      if ((ingested.chain?.available_providers.length ?? 0) > 0) {
        return t("chain.step_needs_parents", { label: step.label });
      }
    }
    const created = await createStepJob(steps, index);
    const { job } = created;
    const fields = installableFields(job.setup_schema?.fields);
    let values: Record<string, unknown> = {};
    if (fields.some((field) => field.required)) {
      setDraft(initialDraft(fields));
      setErrors({});
      setPhase({ kind: "installing", steps, index, form: fields });
      values = await new Promise<Record<string, unknown>>((resolve) => {
        resolver.current = resolve;
      });
      setPhase({ kind: "installing", steps, index, form: null });
    }
    const configured = await configureStepJob(steps, index, created, values);
    return settleStep(configured, step, notRunning);
  };

  const settleStep = async (
    job: InstallJob,
    step: ChainStep,
    notRunning: string[],
  ): Promise<string | null> => {
    if (job.state === "active") return null;
    if (job.state === "errored") {
      notRunning.push(step.label);
      return null;
    }
    if (job.state === "awaiting_config") {
      await cancelInstallJob(job.id).catch(() => undefined);
    }
    if (job.error?.code === "install.validation_failed") {
      return t("chain.step_validation_failed", { label: step.label });
    }
    return (
      job.error?.message ??
      t("chain.step_ended", { label: step.label, state: job.state })
    );
  };

  const run = async () => {
    const steps = planSteps();
    const notRunning: string[] = [];
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index] as ChainStep;
      const failure = await runStep(steps, index, notRunning)
        .then((message) => message)
        .catch(
          (cause: unknown) =>
            `${step.label}: ${keptDataError(cause) ?? describe(cause)}`,
        );
      if (failure) {
        setPhase({ kind: "error", message: failure });
        return;
      }
    }
    setPhase({ kind: "success", notRunning });
  };

  const confirmStep = (fields: InstallSetupField[]) => {
    const invalid = validateDraft(fields, draft, {});
    setErrors(invalid);
    if (Object.keys(invalid).length > 0) return;
    const resolve = resolver.current;
    resolver.current = null;
    resolve?.(extractValues(fields, draft));
  };

  const installing = phase.kind === "installing" || phase.kind === "confirm";
  const chainSteps: ProcessStep[] =
    phase.kind === "installing" || phase.kind === "confirm"
      ? phase.steps.map((step, index) => ({
          label: step.label,
          state:
            index < phase.index
              ? ("done" as const)
              : index === phase.index
                ? ("current" as const)
                : ("pending" as const),
        }))
      : [];

  return (
    <Modal
      open
      width={640}
      title={
        phase.kind === "confirm"
          ? refusalTitle(phase.refusal, phase.steps[phase.index]?.label ?? "")
          : t("chain.title", { name: targetName })
      }
      description={
        phase.kind === "installing" || phase.kind === "confirm"
          ? t("chain.step_of", {
              current: phase.index + 1,
              total: phase.steps.length,
            })
          : t("chain.intro")
      }
      onClose={installing ? undefined : onClose}
      footer={
        phase.kind === "review" ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("button.cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={!allChosen}
              onClick={() => void run()}
            >
              {t("chain.install_all")}
            </Button>
          </>
        ) : phase.kind === "confirm" ? (
          <>
            <Button variant="ghost" onClick={() => answerConfirm(false)}>
              {t("button.cancel")}
            </Button>
            {phase.refusal.kind === "kept_data" && (
              <Button
                variant="secondary"
                href={pluginDataHref(
                  phase.steps[phase.index]?.pluginId ?? targetId,
                )}
              >
                {t("kept_data_confirm.delete_first")}
              </Button>
            )}
            <Button variant="primary" onClick={() => answerConfirm(true)}>
              {refusalConfirmLabel(phase.refusal)}
            </Button>
          </>
        ) : phase.kind === "installing" ? (
          phase.form ? (
            <Button
              variant="primary"
              onClick={() => confirmStep(phase.form as InstallSetupField[])}
            >
              {t("chain.confirm_step")}
            </Button>
          ) : undefined
        ) : (
          <Button
            variant={phase.kind === "success" ? "primary" : "secondary"}
            onClick={onClose}
          >
            {t("button.close")}
          </Button>
        )
      }
    >
      {phase.kind === "review" && (
        <Stack gap={16}>
          {selections.map((selection, index) => (
            <Stack key={selection.capability} gap={8}>
              <Row gap={8}>
                <Hint>{t("chain.prerequisite", { position: index + 1 })}</Hint>
                <Code>{selection.capability}</Code>
              </Row>
              {selection.candidates.length === 0 ? (
                <Status tone="down">{t("chain.no_provider")}</Status>
              ) : (
                <RadioGroup
                  aria-label={selection.capability}
                  value={selection.providerId ?? undefined}
                  onChange={(value) =>
                    setSelections((current) =>
                      current.map((entry, position) =>
                        position === index
                          ? { ...entry, providerId: value }
                          : entry,
                      ),
                    )
                  }
                >
                  {selection.candidates.map((candidate) => (
                    <Radio
                      key={candidate.id}
                      value={candidate.id}
                      label={candidate.name}
                      description={
                        <ProviderNote
                          candidate={candidate}
                          only={selection.candidates.length === 1}
                        />
                      }
                    />
                  ))}
                </RadioGroup>
              )}
            </Stack>
          ))}
          <Row gap={8}>
            <Hint>
              {t("chain.target", { position: selections.length + 1 })}
            </Hint>
            <span className="text-14 text-ink">{targetName}</span>
          </Row>
        </Stack>
      )}
      {phase.kind === "installing" && (
        <Stack gap={16}>
          <ProcessChain steps={chainSteps} />
          {phase.form && (
            <Stack gap={12}>
              <Hint>{t("chain.provider_needs_config")}</Hint>
              <SetupForm
                fields={phase.form}
                draft={draft}
                files={{}}
                errors={errors}
                onDraft={setDraft}
                onFiles={() => undefined}
              />
            </Stack>
          )}
        </Stack>
      )}
      {phase.kind === "confirm" && (
        <Stack gap={16}>
          <ProcessChain steps={chainSteps} />
          <InstallRefusalBody
            refusal={phase.refusal}
            pluginName={phase.steps[phase.index]?.label ?? ""}
          />
        </Stack>
      )}
      {phase.kind === "success" &&
        (phase.notRunning.length > 0 ? (
          <Stack gap={6}>
            <Status tone="warn">{t("chain.not_all_running")}</Status>
            <Hint>
              {t("chain.not_running_list", {
                name: targetName,
                plugins: format.list(phase.notRunning),
              })}
            </Hint>
          </Stack>
        ) : (
          <OkNotice title={t("chain.all_installed")}>
            {t("chain.all_active", { name: targetName })}
          </OkNotice>
        ))}
      {phase.kind === "error" && (
        <ErrorBlock what={phase.message} todo={t("chain.error_todo")} />
      )}
    </Modal>
  );
}
