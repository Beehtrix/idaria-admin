"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Button,
  Callout,
  Code,
  ErrorBlock,
  Hint,
  Modal,
  ProgressBeam,
  Stack,
  type StepItem,
  WizardSteps,
} from "@/components/ui";
import {
  ApiError,
  cancelInstallJob,
  configureInstallJob,
  createInstallJob,
  getPluginGrants,
  installFromSource,
  type PluginGrantsView,
} from "@/lib/core/api";
import { pickLocalized } from "@/lib/core/localized";
import type {
  InstallChainResolution,
  InstallJob,
  InstallValidationError,
  Plugin,
} from "@/lib/core/store-types";

import { ConductorOnlyTools } from "./conductor-only";
import { DependencyChain } from "./dependency-chain";
import {
  EntitySystemOverlapNotice,
  useEntitySystemOverlaps,
} from "./entity-system-overlap-notice";
import { GrantStep, hasGrantsToAsk } from "./grant-step";
import {
  configureRefusal,
  confirmInstallRefusal,
  type InstallConfirmations,
  type InstallRefusal,
  installRefusal,
  isKeptDataUnreadable,
  pendingRefusal,
} from "./install-confirm";
import {
  InstallRefusalBody,
  useRefusalConfirmLabel,
  useRefusalTitle,
} from "./install-confirm-body";
import { KEPT_DATA_CODE } from "./install-kept-data";
import { mcpDependenciesOf } from "./mcp-dependencies";
import { McpDependencies } from "./mcp-dependencies-view";
import { hasExistingDataHint } from "./plugin-data/existing-data";
import { pluginDataHref } from "./plugin-data/plugin-data-paths";
import {
  ActivationNotice,
  OkNotice,
  PluginMarkdown,
  useStoreErrorText,
} from "./plugin-text";
import { parseErrorBody, stringParams } from "./plugins-api";
import {
  extractValues,
  fileDocuments,
  initialDraft,
  installableFields,
  type SetupDraft,
  type SetupErrors,
  type SetupFiles,
  SetupForm,
  validateDraft,
} from "./setup-form";

type Phase =
  | { kind: "creating" }
  | {
      kind: "confirm";
      refusal: InstallRefusal;
      busy: boolean;
      /** What the administrator confirmed before this refusal. */
      given: InstallConfirmations;
      /** Configure found kept data (ADR 0441): keep the values entered. */
      resume: boolean;
      /** The last try failed in a way worth retrying (`kept_data_unreadable`). */
      failure?: unknown;
    }
  | { kind: "form"; job: InstallJob }
  | { kind: "submitting"; job: InstallJob }
  | {
      kind: "error";
      job: InstallJob | null;
      error?: unknown;
      what?: string;
      activation?: { code: unknown; detail: string | null };
    }
  | { kind: "wizard"; resolution: InstallChainResolution }
  | { kind: "permissions"; grants: PluginGrantsView; existingData: boolean }
  | { kind: "success" };

const KNOWN_STEPS = new Set([
  "awaiting_config",
  "validating",
  "activating",
  "completed",
  "installed_missing_permissions",
  "installed_activation_failed",
  "cancelled",
  "failed",
]);

function fieldErrors(details: unknown): SetupErrors {
  if (!Array.isArray(details)) return {};
  const next: SetupErrors = {};
  for (const entry of details as InstallValidationError[]) {
    if (typeof entry?.key !== "string") continue;
    if (typeof entry.message !== "string") continue;
    next[entry.key] = {
      message: entry.message,
      ...(typeof entry.code === "string" ? { code: entry.code } : {}),
      ...(stringParams(entry.params)
        ? { params: stringParams(entry.params) }
        : {}),
    };
  }
  return next;
}

function missingChain(error: unknown): InstallChainResolution | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = parseErrorBody(error);
  if (body?.code !== "install.missing_capability" || !body.details) return null;
  const chain = body.details as InstallChainResolution;
  return Array.isArray(chain.unresolved_requires) &&
    Array.isArray(chain.available_providers)
    ? chain
    : null;
}

/** The whole install, from fetching the package to the grants. */
export function InstallFlow({
  plugin,
  onDone,
}: {
  plugin: Plugin;
  onDone: () => void;
}) {
  const t = useTranslations("plugins");
  const storeError = useStoreErrorText();
  const { overlaps, unavailable } = useEntitySystemOverlaps(plugin);
  const refusalTitle = useRefusalTitle();
  const refusalConfirmLabel = useRefusalConfirmLabel();
  const remote = Boolean(plugin.source);
  const locale = useLocale();
  const guide = pickLocalized(plugin.setup_guide, locale);
  const [phase, setPhase] = useState<Phase>({ kind: "creating" });
  const [draft, setDraft] = useState<SetupDraft>({});
  const [files, setFiles] = useState<SetupFiles>({});
  const [errors, setErrors] = useState<SetupErrors>({});
  const started = useRef(false);
  const closed = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  /** The confirmations the current job was created with. */
  const given = useRef<InstallConfirmations>({});

  /** `resume` keeps what the administrator entered for a re-created job. */
  const openForm = (job: InstallJob, resume = false) => {
    if (!resume) {
      setDraft(initialDraft(installableFields(job.setup_schema?.fields)));
      setFiles({});
    }
    setErrors({});
    setPhase({ kind: "form", job });
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const run = async () => {
      if (remote) {
        const fetched = await installFromSource(plugin.id, plugin.version);
        if (fetched.chain && fetched.chain.available_providers.length > 0) {
          setPhase({ kind: "wizard", resolution: fetched.chain });
          return;
        }
      }
      const { job } = await createInstallJob(plugin.id);
      if (closed.current) {
        await cancelInstallJob(job.id).catch(() => undefined);
        return;
      }
      openForm(job);
    };
    void run()
      .then(() => undefined)
      .catch((cause: unknown) => {
        const resolution = missingChain(cause);
        const refusal = installRefusal(cause);
        setPhase(
          refusal
            ? {
                kind: "confirm",
                refusal,
                busy: false,
                given: {},
                resume: false,
              }
            : resolution
              ? { kind: "wizard", resolution }
              : {
                  kind: "error",
                  job: null,
                  error: cause,
                  what: storeError(cause),
                },
        );
      });
    // The flow runs once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const close = () => {
    closed.current = true;
    if (phase.kind === "form" || (phase.kind === "error" && phase.job)) {
      void cancelInstallJob((phase.job as InstallJob).id).catch(
        () => undefined,
      );
    }
    onDone();
  };

  /**
   * The administrator confirmed an blueprint, a system function or adopting kept
   * data: create the job for real, with every confirmation given so far. The
   * kernel asks one at a time, so a further refusal asks again.
   */
  const confirmRefusal = async () => {
    if (phase.kind !== "confirm" || phase.busy) return;
    setPhase({ ...phase, busy: true });
    const confirmed = confirmInstallRefusal(phase.refusal, phase.given);
    const { refusal, resume } = phase;
    await createInstallJob(plugin.id, confirmed)
      .then(async ({ job }) => {
        if (closed.current) {
          await cancelInstallJob(job.id).catch(() => undefined);
          return job;
        }
        given.current = confirmed;
        openForm(job, resume);
        return job;
      })
      .catch((cause: unknown) => {
        const next = pendingRefusal(cause, confirmed);
        setPhase(
          next
            ? {
                kind: "confirm",
                refusal: next,
                busy: false,
                given: confirmed,
                resume,
              }
            : isKeptDataUnreadable(cause)
              ? // Retry keeps every confirmation given so far.
                {
                  kind: "confirm",
                  refusal,
                  busy: false,
                  given: phase.given,
                  resume,
                  failure: cause,
                }
              : {
                  kind: "error",
                  job: null,
                  error: cause,
                  what: storeError(cause),
                },
        );
      });
  };

  const settle = async (job: InstallJob) => {
    const grants = await getPluginGrants(job.plugin_id)
      .then((view) => view)
      .catch(() => null);
    if (grants && hasGrantsToAsk(grants)) {
      setPhase({
        kind: "permissions",
        grants,
        existingData: hasExistingDataHint(job.activation_state?.missing),
      });
      return;
    }
    if (job.state === "errored") {
      setPhase({
        kind: "error",
        job: null,
        activation: {
          code: job.activation_state?.error_code,
          detail: job.activation_state?.error ?? null,
        },
      });
      return;
    }
    setPhase({ kind: "success" });
    timer.current = window.setTimeout(onDone, 1000);
  };

  const submit = async (job: InstallJob) => {
    const fields = installableFields(job.setup_schema?.fields);
    const invalid = validateDraft(fields, draft, files);
    setErrors(invalid);
    if (Object.keys(invalid).length > 0) return;
    setPhase({ kind: "submitting", job });
    const documents = await fileDocuments(files);
    await configureInstallJob(job.id, extractValues(fields, draft), documents)
      .then(async ({ job: next }) => {
        if (next.state === "active" || next.state === "errored") {
          await settle(next);
        } else if (next.state === "awaiting_config" && next.error) {
          setErrors(fieldErrors(next.error.details));
          setPhase({ kind: "form", job: next });
        } else if (next.state === "failed") {
          setPhase({
            kind: "error",
            job: null,
            error: new ApiError(
              409,
              next.error?.message ?? next.state,
              JSON.stringify(next.error ?? {}),
            ),
          });
        } else {
          setPhase({
            kind: "error",
            job: next,
            what: t("install.unexpected_state", { state: next.state }),
          });
        }
        return next;
      })
      .catch((cause: unknown) => {
        const body = parseErrorBody(cause);
        if (Array.isArray(body?.details)) {
          setErrors(fieldErrors(body.details));
          setPhase({ kind: "form", job });
          return;
        }
        // ADR 0441: the kernel cancelled the job over kept data. Ask, then
        // a new job with the adoption gets the values entered so far.
        const refusal = configureRefusal(cause, given.current);
        if (refusal) {
          setPhase({
            kind: "confirm",
            refusal,
            busy: false,
            given: given.current,
            resume: true,
          });
          return;
        }
        const gone =
          body?.code === KEPT_DATA_CODE ||
          body?.code === "install.wrong_state" ||
          body?.code === "install.job_not_found";
        setPhase({
          kind: "error",
          job: gone ? null : job,
          error: cause,
          what: storeError(cause),
        });
      });
  };

  if (phase.kind === "wizard") {
    return (
      <DependencyChain
        targetId={plugin.id}
        targetName={plugin.name}
        resolution={phase.resolution}
        onClose={onDone}
      />
    );
  }

  const job =
    phase.kind === "form" || phase.kind === "submitting"
      ? phase.job
      : phase.kind === "error"
        ? phase.job
        : null;
  const fields = installableFields(job?.setup_schema?.fields);
  const failed = phase.kind === "error";
  const position =
    phase.kind === "creating" || phase.kind === "confirm"
      ? 0
      : phase.kind === "form"
        ? 1
        : phase.kind === "submitting"
          ? 2
          : phase.kind === "error"
            ? phase.activation
              ? 3
              : 1
            : phase.kind === "permissions"
              ? 4
              : 5;
  const names = ["fetch", "configure", "validate", "activate", "grant"];
  const steps: StepItem[] = names.flatMap((name, index) => {
    if (name === "fetch" && !remote) return [];
    const offset = !remote && position === 0 ? 1 : position;
    return [
      {
        label: t(`install.step_${name}`),
        state:
          index < offset
            ? ("done" as const)
            : index === offset
              ? failed
                ? ("failed" as const)
                : ("current" as const)
              : ("pending" as const),
      },
    ];
  });

  return (
    <Modal
      open
      width={640}
      title={
        phase.kind === "confirm"
          ? refusalTitle(phase.refusal, plugin.name)
          : t("install.title", { name: plugin.name })
      }
      description={
        plugin.source
          ? t("install.from_source", {
              version: plugin.version,
              source: plugin.source.name,
            })
          : plugin.version
      }
      onClose={
        phase.kind === "submitting" || (phase.kind === "confirm" && phase.busy)
          ? undefined
          : close
      }
      footer={
        phase.kind === "permissions" ? undefined : (
          <>
            <Button
              variant="ghost"
              disabled={
                phase.kind === "submitting" ||
                (phase.kind === "confirm" && phase.busy)
              }
              onClick={close}
            >
              {phase.kind === "form" ||
              phase.kind === "confirm" ||
              phase.kind === "submitting" ||
              phase.kind === "creating"
                ? t("button.cancel")
                : t("button.close")}
            </Button>
            {phase.kind === "confirm" && phase.refusal.kind === "kept_data" && (
              <Button
                variant="secondary"
                disabled={phase.busy}
                href={pluginDataHref(plugin.id)}
              >
                {t("kept_data_confirm.delete_first")}
              </Button>
            )}
            {phase.kind === "confirm" && (
              <Button
                variant="primary"
                loading={phase.busy}
                onClick={() => void confirmRefusal()}
              >
                {refusalConfirmLabel(phase.refusal)}
              </Button>
            )}
            {job &&
              (phase.kind === "form" ||
                phase.kind === "submitting" ||
                failed) && (
                <Button
                  variant="primary"
                  loading={phase.kind === "submitting"}
                  onClick={() => void submit(job)}
                >
                  {t("install.submit")}
                </Button>
              )}
          </>
        )
      }
    >
      <Stack gap={16}>
        <WizardSteps steps={steps} />
        {phase.kind === "confirm" && phase.failure !== undefined && (
          <ErrorBlock error={phase.failure} />
        )}
        {phase.kind === "confirm" && (
          <InstallRefusalBody
            refusal={phase.refusal}
            pluginName={plugin.name}
          />
        )}
        {phase.kind === "creating" && (
          <ProgressBeam
            label={t(remote ? "install.fetching" : "install.creating_job")}
          />
        )}
        {phase.kind === "submitting" && (
          <ProgressBeam label={t("install.installing")} />
        )}
        {job && (
          <>
            <EntitySystemOverlapNotice
              overlaps={overlaps}
              unavailable={unavailable}
            />
            <ConductorOnlyTools tools={plugin.conductor_only_tools} />
            <McpDependencies dependencies={mcpDependenciesOf(plugin)} />
            <Hint>{t("install.trust")}</Hint>
            {guide && (
              <Callout title={t("install.guide")}>
                <PluginMarkdown source={guide} />
              </Callout>
            )}
            {fields.length === 0 ? (
              <Hint>{t("install.no_config")}</Hint>
            ) : (
              <SetupForm
                fields={fields}
                draft={draft}
                files={files}
                errors={errors}
                disabled={phase.kind === "submitting"}
                onDraft={setDraft}
                onFiles={setFiles}
              />
            )}
            <Hint>
              {t.rich("install.job_line", {
                id: job.id.slice(0, 10),
                step:
                  job.step_code && KNOWN_STEPS.has(job.step_code)
                    ? t(`install.job_step_${job.step_code}`)
                    : job.current_step,
                code: (chunks) => <Code color="text">{chunks}</Code>,
              })}
            </Hint>
            <Hint>{t("install.secrets_note")}</Hint>
          </>
        )}
        {phase.kind === "permissions" && (
          <GrantStep
            grants={phase.grants}
            existingData={phase.existingData}
            onFinish={onDone}
          />
        )}
        {phase.kind === "success" && <OkNotice title={t("install.success")} />}
        {phase.kind === "error" &&
          (phase.activation ? (
            <ActivationNotice
              lead={t("install.activation_failed_lead")}
              code={phase.activation.code}
              detail={phase.activation.detail}
            />
          ) : (
            <ErrorBlock error={phase.error} what={phase.what} />
          ))}
      </Stack>
    </Modal>
  );
}
