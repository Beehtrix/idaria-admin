"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Button,
  Code,
  DropZone,
  ErrorBlock,
  Fact,
  FactGrid,
  Hint,
  Modal,
  ProgressBeam,
  Row,
  Stack,
  Status,
} from "@/components/ui";
import { parseActivationResult } from "@/lib/core/activation-error";
import { ApiError, uploadPackage } from "@/lib/core/api";
import type {
  UploadedPackage,
  UploadPackageResponse,
} from "@/lib/core/store-types";

import { rawActivationCode } from "./activation-codes";
import {
  type UpdateReason,
  type UpdateRefusalExtras,
  updateRefusalExtras,
  updateRefusalReasons,
} from "./install-confirm";
import { UpdateReasonList } from "./install-confirm-body";
import { ActivationNotice, OkNotice, useStoreErrorText } from "./plugin-text";
import { parseErrorBody } from "./plugins-api";

type Failure = { code: unknown; detail: string | null };

type State =
  | { kind: "idle" }
  | { kind: "uploading"; name: string; loaded: number; total: number }
  | {
      kind: "done";
      pkg: UploadedPackage;
      failure: Failure | null;
      replaced?: string;
    }
  | {
      kind: "error";
      error?: unknown;
      what?: string;
      code?: string;
      retry?: File;
      /** #2088: the upload changes what the plugin is to the instance. */
      confirm?: {
        file: File;
        reasons: UpdateReason[];
        extras: UpdateRefusalExtras;
      };
    };

function humanBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

function failureOf(response: UploadPackageResponse): Failure | null {
  const activation = parseActivationResult(response.activation);
  if (activation?.state === "errored") {
    return {
      code: rawActivationCode(response.activation, activation.error_code),
      detail: activation.error,
    };
  }
  return response.activation_error
    ? { code: undefined, detail: response.activation_error }
    : null;
}

export function UploadModal({
  onClose,
  onUploaded,
}: {
  onClose: () => void;
  onUploaded: () => void;
}) {
  const t = useTranslations("plugins");
  const storeError = useStoreErrorText();
  const [state, setState] = useState<State>({ kind: "idle" });
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);

  const send = async (
    file: File,
    flags: { allowDowngrade?: boolean; confirmBlueprint?: boolean } = {},
  ) => {
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setState({
        kind: "error",
        what: t("upload.only_zip", { name: file.name }),
      });
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setState({
      kind: "uploading",
      name: file.name,
      loaded: 0,
      total: file.size,
    });
    await uploadPackage(file, {
      signal: controller.signal,
      onProgress: (loaded, total) =>
        setState({ kind: "uploading", name: file.name, loaded, total }),
      ...(flags.allowDowngrade ? { allowDowngrade: true } : {}),
      ...(flags.confirmBlueprint ? { confirmBlueprint: true } : {}),
    })
      .then((response) => {
        setState({
          kind: "done",
          pkg: response.package,
          failure: failureOf(response),
          ...(response.replaced_version
            ? { replaced: response.replaced_version }
            : {}),
        });
        onUploaded();
        return response;
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) {
          setState({ kind: "idle" });
          return;
        }
        const code = parseErrorBody(cause)?.code;
        const reasons = flags.confirmBlueprint
          ? null
          : updateRefusalReasons(cause);
        setState({
          kind: "error",
          error: cause,
          what:
            storeError(cause) ??
            (cause instanceof ApiError && !code
              ? t("upload.failed")
              : undefined),
          ...(code ? { code } : {}),
          ...(code === "package.downgrade_blocked" ? { retry: file } : {}),
          ...(reasons
            ? {
                confirm: {
                  file,
                  reasons,
                  extras: updateRefusalExtras(cause),
                },
              }
            : {}),
        });
      });
  };

  const uploading = state.kind === "uploading";
  const percent =
    state.kind === "uploading" && state.total > 0
      ? Math.min(100, Math.round((state.loaded / state.total) * 100))
      : 0;

  return (
    <Modal
      open
      width={520}
      title={t("upload.title")}
      description={t("upload.intro")}
      onClose={uploading ? undefined : onClose}
      footer={
        uploading ? (
          <Button variant="ghost" onClick={() => abort.current?.abort()}>
            {t("button.cancel")}
          </Button>
        ) : (
          <Button variant="ghost" onClick={onClose}>
            {t("button.close")}
          </Button>
        )
      }
    >
      <Stack gap={14}>
        <Hint>{t("upload.trust")}</Hint>
        {(state.kind === "idle" || state.kind === "error") && (
          <DropZone
            label={t("upload.drop")}
            hint={t("upload.drop_hint")}
            accept="application/zip,application/x-zip-compressed,.zip"
            onFile={(file) => void send(file)}
          />
        )}
        {state.kind === "uploading" && (
          <Stack gap={6}>
            <Row gap={8} justify="between">
              <Code size={12} color="text">
                {state.name}
              </Code>
              <Hint>
                <span className="tabular-nums">
                  {humanBytes(state.loaded)} / {humanBytes(state.total)} ·{" "}
                  {percent}%
                </span>
              </Hint>
            </Row>
            <ProgressBeam value={percent} label={t("upload.progress")} />
          </Stack>
        )}
        {state.kind === "done" && (
          <Stack>
            <OkNotice
              title={t("upload.in_catalog", {
                id: state.pkg.id,
                version: state.pkg.version,
              })}
            >
              {state.replaced
                ? t("upload.replaced", { previous: state.replaced })
                : undefined}
            </OkNotice>
            <FactGrid columns={3}>
              <Fact label={t("upload.size")}>
                {humanBytes(state.pkg.zip_bytes)} →{" "}
                {humanBytes(state.pkg.extracted_bytes)}
              </Fact>
              <Fact label={t("upload.files")}>{state.pkg.file_count}</Fact>
              <Fact label={t("meta.sha256")}>
                <Code>{state.pkg.sha256.slice(0, 10)}</Code>
              </Fact>
            </FactGrid>
            {state.pkg.peers_missing.length > 0 && (
              <Status tone="warn">
                {t("upload.peers_missing", {
                  peers: state.pkg.peers_missing.join(", "),
                })}
              </Status>
            )}
            {state.failure && (
              <ActivationNotice
                lead={t("upload.activation_failed")}
                code={state.failure.code}
                detail={state.failure.detail}
              />
            )}
            <Row>
              <Button size={32} onClick={() => setState({ kind: "idle" })}>
                {t("upload.another")}
              </Button>
            </Row>
          </Stack>
        )}
        {state.kind === "error" && (
          <Stack>
            <ErrorBlock
              error={state.error}
              what={state.what}
              details={state.code}
            />
            {state.confirm && (
              <>
                <UpdateReasonList
                  reasons={state.confirm.reasons}
                  extras={state.confirm.extras}
                />
                <Row>
                  <Button
                    variant="danger"
                    size={32}
                    onClick={() =>
                      void send(state.confirm?.file as File, {
                        confirmBlueprint: true,
                      })
                    }
                  >
                    {t("upload.confirm_blueprint")}
                  </Button>
                </Row>
              </>
            )}
            {state.retry && (
              <Row>
                <Button
                  variant="danger"
                  size={32}
                  onClick={() =>
                    void send(state.retry as File, { allowDowngrade: true })
                  }
                >
                  {t("upload.confirm_downgrade")}
                </Button>
              </Row>
            )}
          </Stack>
        )}
      </Stack>
    </Modal>
  );
}
