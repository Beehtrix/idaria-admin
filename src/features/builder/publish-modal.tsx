"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import {
  Button,
  Checkbox,
  ErrorBlock,
  Fact,
  FactGrid,
  Hint,
  InlineNotice,
  Modal,
  Mono,
  Pre,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import { ActivationNotice } from "@/features/plugins/plugin-text";
import { getBuilderInstallManifest, installBuilderDraft } from "@/lib/core/api";
import type {
  BuilderInstallManifest,
  BuilderInstallOptions,
} from "@/lib/core/builder-types";
import { packageErrorText } from "@/lib/core/package-error-text";
import { useResource } from "@/lib/use-resource";

import { ManifestReview } from "./manifest-review";
import {
  blocksPublish,
  bumpPatch,
  downgradeConfirmation,
  isReviewStale,
  type PublishFailure,
  reviewOptions,
} from "./publish-review";
import { useWorkspace } from "./workspace-context";

type Phase =
  | { kind: "idle" }
  | { kind: "publishing" }
  | { kind: "failed"; failure: PublishFailure }
  | { kind: "published"; id: string; version: string; activated: boolean };

function pluginHref(id: string): string {
  return `/capabilities/plugins/${encodeURIComponent(id)}`;
}

function detailRows(failure: PublishFailure): {
  title: "typescript" | "codegen";
  rows: string[];
} | null {
  const details = failure.details;
  if (!details || typeof details !== "object") return null;
  if (failure.reason === "build_failed") {
    const { errors } = details as { errors?: unknown };
    if (!Array.isArray(errors) || errors.length === 0) return null;
    return {
      title: "typescript",
      rows: errors.slice(0, 10).map((raw) => {
        const row = raw as {
          path?: string;
          line?: number;
          col?: number;
          code?: string;
          message?: string;
        };
        return `${row.path ?? "?"}:${row.line ?? "?"}:${row.col ?? "?"} ${row.code ?? ""} ${row.message ?? ""}`;
      }),
    };
  }
  if (failure.reason === "codegen_failed") {
    const { issues } = details as { issues?: unknown };
    if (!Array.isArray(issues) || issues.length === 0) return null;
    return {
      title: "codegen",
      rows: issues.map((raw) => {
        const row = raw as { code?: string; detail?: string };
        return `${row.code ?? "?"} ${row.detail ?? ""}`;
      }),
    };
  }
  return null;
}

/** Package refusals in the administrator's locale, the server text otherwise. */
function usePackageText(): (failure: PublishFailure) => string {
  const t = useTranslations("plugins");
  return (failure) =>
    packageErrorText(
      failure.code,
      failure.params,
      failure.message,
      (key, values) => {
        const path = `upload_error.${key.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`)}`;
        return t.has(path) ? t(path, values) : failure.message;
      },
    );
}

function FailureNotice({
  failure,
  version,
  busy,
  onReview,
  onBump,
  onDowngrade,
}: {
  failure: PublishFailure;
  version: string;
  busy: boolean;
  onReview: () => void;
  onBump: (next: string) => void;
  onDowngrade?: (
    confirmation: NonNullable<BuilderInstallOptions["downgradeConfirmation"]>,
  ) => void;
}) {
  const t = useTranslations("builder");
  const packageText = usePackageText();

  if (failure.reason === "activation_failed") {
    const details = (failure.details ?? {}) as {
      errorCode?: unknown;
      pluginId?: unknown;
    };
    return (
      <Stack gap={6}>
        <ActivationNotice
          lead={t("publish.activation_failed")}
          code={details.errorCode}
          detail={failure.message}
        />
        {typeof details.pluginId === "string" && (
          <TextLink href={pluginHref(details.pluginId)} icon="arrow-right">
            {t("publish.open_plugin")}
          </TextLink>
        )}
      </Stack>
    );
  }

  const stale = isReviewStale(failure);
  const downgrade = failure.code === "package.downgrade_blocked";
  const key = stale
    ? "review_stale"
    : downgrade
      ? "downgrade"
      : failure.code === "package.incompatible_core"
        ? "incompatible_core"
        : failure.reason;
  const duplicate =
    failure.reason === "conflict" && failure.code.includes("duplicate_version");
  const bumped = duplicate ? bumpPatch(version) : null;
  const confirmation = downgradeConfirmation(failure, version);
  const details = detailRows(failure);

  let actions: ReactNode;
  if (confirmation && onDowngrade) {
    actions = (
      <Button
        size={32}
        variant="danger"
        disabled={busy}
        onClick={() => onDowngrade(confirmation)}
      >
        {t("publish.confirm_downgrade", { version: confirmation.toVersion })}
      </Button>
    );
  } else {
    actions = (
      <>
        {bumped && (
          <Button
            size={32}
            variant="primary"
            disabled={busy}
            onClick={() => onBump(bumped)}
          >
            {t("publish.bump", { current: version, next: bumped })}
          </Button>
        )}
        <Button size={32} disabled={busy} onClick={onReview}>
          {t("button.review_again")}
        </Button>
      </>
    );
  }

  return (
    <InlineNotice
      tone="down"
      title={t(`publish_failure.${key}_title`)}
      actions={actions}
    >
      <Stack gap={6}>
        <Mono size={12} color="meta">
          {failure.code}
        </Mono>
        <span>{stale ? t("publish.review_stale") : packageText(failure)}</span>
        {duplicate && !bumped && (
          <span>{t("publish.bump_invalid", { version })}</span>
        )}
        <span>{t(`publish_failure.${key}_hint`)}</span>
        {details && (
          <details>
            <summary className="cursor-pointer text-13 text-meta">
              {t(`publish.details_${details.title}`, {
                count: details.rows.length,
              })}
            </summary>
            <div className="mt-8">
              <Pre>{details.rows.join("\n")}</Pre>
            </div>
          </details>
        )}
      </Stack>
    </InlineNotice>
  );
}

function PublishedNotice({
  phase,
}: {
  phase: Extract<Phase, { kind: "published" }>;
}) {
  const t = useTranslations("builder");
  return (
    <Stack gap={6}>
      <Status tone="ok">
        {t("publish.success", { id: phase.id, version: phase.version })}
      </Status>
      <Hint>
        {phase.activated
          ? t("publish.success_activated")
          : t("publish.success_needs_install")}
      </Hint>
      <TextLink href={pluginHref(phase.id)} icon="arrow-right">
        {t("publish.open_plugin")}
      </TextLink>
    </Stack>
  );
}

function PublishDialog({ onClose }: { onClose: () => void }) {
  const t = useTranslations("builder");
  const { draft, patchSpec } = useWorkspace();
  const { spec } = draft;
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [acknowledged, setAcknowledged] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // A new draft revision means a new review: the server refuses a publish
  // whose fingerprint no longer matches (`builder.install_review_stale`).
  const review = useResource(
    () => getBuilderInstallManifest(draft.id),
    [draft.id, draft.updatedAt, attempt],
  );
  const reviewed: BuilderInstallManifest | null =
    review.loading || review.error !== undefined ? null : (review.data ?? null);
  const busy = phase.kind === "publishing";
  const version = reviewed?.version ?? spec.version;
  const blocked =
    phase.kind === "published" ||
    (phase.kind === "failed" && blocksPublish(phase.failure));

  const reviewAgain = () => {
    setPhase({ kind: "idle" });
    setAttempt((count) => count + 1);
  };

  const publish = async (
    downgrade?: BuilderInstallOptions["downgradeConfirmation"],
  ) => {
    if (!reviewed) return;
    setPhase({ kind: "publishing" });
    await installBuilderDraft(draft.id, reviewOptions(reviewed, downgrade))
      .then((result) => {
        setPhase(
          result.ok
            ? {
                kind: "published",
                id: result.publishedAgentId,
                version: result.version,
                activated: result.activated === true,
              }
            : { kind: "failed", failure: result },
        );
        return result;
      })
      .catch((cause: unknown) =>
        setPhase({
          kind: "failed",
          failure: {
            reason: "ingest_failed",
            code: "builder.transport_error",
            message: cause instanceof Error ? cause.message : String(cause),
          },
        }),
      );
  };

  // The bumped version is reviewed again before it is published.
  const bump = async (next: string) => {
    setPhase({ kind: "publishing" });
    await patchSpec([{ op: "replace", path: "/version", value: next }])
      .then(() => setPhase({ kind: "idle" }))
      .catch((cause: unknown) =>
        setPhase({
          kind: "failed",
          failure: {
            reason: "conflict",
            code: "builder.bump_patch_failed",
            message: cause instanceof Error ? cause.message : String(cause),
          },
        }),
      );
  };

  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      title={t("publish.title")}
      tone="warn"
      description={t("publish.description", {
        id: reviewed?.pluginId ?? spec.id,
        version,
      })}
      width={640}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t("button.back")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!acknowledged || !reviewed || blocked}
            onClick={() => void publish()}
          >
            {t("button.publish")}
          </Button>
        </>
      }
    >
      <Stack gap={14}>
        {phase.kind === "published" && <PublishedNotice phase={phase} />}
        {phase.kind === "failed" && (
          <FailureNotice
            failure={phase.failure}
            version={version}
            busy={busy}
            onReview={reviewAgain}
            onBump={(next) => void bump(next)}
            {...(reviewed
              ? { onDowngrade: (confirmation) => void publish(confirmation) }
              : {})}
          />
        )}
        <FactGrid columns={3}>
          <Fact label={t("publish.id")}>
            <Mono size={13}>{spec.id}</Mono>
          </Fact>
          <Fact label={t("publish.name")}>{spec.name}</Fact>
          <Fact label={t("publish.version")}>
            <Mono size={13}>{spec.version}</Mono>
          </Fact>
          <Fact label={t("publish.category")}>{spec.category}</Fact>
          <Fact label={t("publish.domain")}>
            <Mono size={13}>{spec.domain}</Mono>
          </Fact>
          <Fact label={t("publish.template")}>
            <Mono size={13}>{spec.template ?? "integration"}</Mono>
          </Fact>
        </FactGrid>
        {spec.description && <Hint>{spec.description}</Hint>}
        {review.error !== undefined ? (
          <ErrorBlock
            error={review.error}
            what={t("publish.manifest_unavailable")}
            onRetry={reviewAgain}
          />
        ) : (
          <ManifestReview review={reviewed} />
        )}
        <Checkbox
          label={t("publish.acknowledge")}
          checked={acknowledged}
          disabled={busy || phase.kind === "published"}
          onChange={(event) => setAcknowledged(event.target.checked)}
        />
      </Stack>
    </Modal>
  );
}

/** Publish review: the manifest the store will get, then the install. */
export function PublishModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return open ? <PublishDialog onClose={onClose} /> : null;
}
