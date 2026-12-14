"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Breadcrumbs,
  Button,
  Checkbox,
  Code,
  ConfirmAction,
  ErrorBlock,
  Hint,
  InlineNotice,
  Menu,
  type MenuItem,
  Monogram,
  ProgressBeam,
  Stack,
  Status,
} from "@/components/ui";
import { useConeLight } from "@/components/ui/use-cone-light";
import { parseActivationResult } from "@/lib/core/activation-error";
import {
  ApiError,
  cloneBuilderDraftFromInstalled,
  deleteUploadedPackage,
  getPrivacyPosture,
  installFromSource,
  uninstallPlugin,
} from "@/lib/core/api";
import { deriveInitials } from "@/lib/core/plugin-initials";
import type { Plugin, StoreGetResponse } from "@/lib/core/store-types";

import { rawActivationCode } from "./activation-codes";
import {
  NO_UPDATE_EXTRAS,
  type UpdateReason,
  updateRefusalExtras,
  updateRefusalReasons,
} from "./install-confirm";
import { UpdateReasonList } from "./install-confirm-body";
import { UninstallDataSummary } from "./plugin-data/uninstall-data-summary";
import type { PluginSituation } from "./plugin-situation";
import {
  ActivationNotice,
  usePluginStatus,
  useStoreErrorText,
} from "./plugin-text";
import {
  type ConnectionResult,
  pluginHref,
  verifyPluginConnection,
} from "./plugins-api";

const PRIVACY_REDACT = "privacy.redact@1";

/** Opens a `ConfirmAction` from a menu entry. */
function ArmOn({
  armed,
  start,
  onArmed,
}: {
  armed: boolean;
  start: () => void;
  onArmed: () => void;
}) {
  useEffect(() => {
    if (!armed) return;
    start();
    onArmed();
  }, [armed, start, onArmed]);
  return null;
}

export type UpdateFailure =
  | { kind: "activation"; code: unknown; detail: string | null }
  | { kind: "error"; error: unknown; what?: string };

const VERDICT_TONE = {
  connected: "ok",
  rejected: "down",
  inconclusive: "neutral",
  no_probe: "neutral",
} as const;

function useUninstallLock(plugin: Plugin): boolean {
  const [locked, setLocked] = useState(false);
  const shield = plugin.provides?.includes(PRIVACY_REDACT) ?? false;
  useEffect(() => {
    if (!shield) return;
    let current = true;
    void getPrivacyPosture()
      .then((posture) => {
        if (current) {
          setLocked(
            posture.force_shielded &&
              posture.provider_ids.includes(plugin.id) &&
              posture.provider_ids.length === 1,
          );
        }
        return posture;
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [shield, plugin.id]);
  return locked;
}

/** Title block and the actions that change the whole plugin. */
export function PluginHeader({
  detail,
  situation,
  adminOpen,
  onToggleAdmin,
  onReload,
  onUpdatingChange,
}: {
  detail: StoreGetResponse;
  situation: PluginSituation | undefined;
  adminOpen: boolean;
  onToggleAdmin: () => void;
  onReload: () => Promise<void>;
  /** An update starts or ends, reload of the plugin included. */
  onUpdatingChange?: (updating: boolean) => void;
}) {
  const t = useTranslations("plugins");
  const router = useRouter();
  const statusOf = usePluginStatus();
  const storeError = useStoreErrorText();
  const { plugin } = detail;
  const installed =
    plugin.install_state === "installed" ||
    plugin.install_state === "update-available";
  const status = statusOf(plugin);
  const shield = plugin.provides?.includes(PRIVACY_REDACT) ?? false;
  const locked = useUninstallLock(plugin);
  const heading = useRef<HTMLHeadingElement>(null);
  useConeLight(heading);
  const [testing, setTesting] = useState(false);
  const [connection, setConnection] = useState<ConnectionResult | null>(null);
  const [updating, setUpdating] = useState(false);
  const [updateFailure, setUpdateFailure] = useState<UpdateFailure | null>(
    null,
  );
  const [cloning, setCloning] = useState(false);
  const [cloneError, setCloneError] = useState<{
    what: string;
    todo?: string;
  } | null>(null);
  const [armed, setArmed] = useState<"uninstall" | "remove" | null>(null);
  const [updateReasons, setUpdateReasons] = useState<UpdateReason[] | null>(
    null,
  );
  const [updateExtras, setUpdateExtras] = useState(NO_UPDATE_EXTRAS);
  const [armUpdate, setArmUpdate] = useState(false);
  const [alsoDelete, setAlsoDelete] = useState(false);

  const test = async () => {
    setTesting(true);
    setConnection(null);
    setConnection(await verifyPluginConnection(plugin.id));
    setTesting(false);
  };

  const update = async (confirmBlueprint = false) => {
    if (!plugin.available_version) return;
    setUpdating(true);
    onUpdatingChange?.(true);
    setUpdateFailure(null);
    await installFromSource(
      plugin.id,
      plugin.available_version,
      confirmBlueprint ? { confirmBlueprint: true } : {},
    )
      .then((result) => {
        const activation = parseActivationResult(result.activation);
        if (activation?.state === "errored") {
          setUpdateFailure({
            kind: "activation",
            code: rawActivationCode(result.activation, activation.error_code),
            detail: activation.error,
          });
        } else if (result.activation_error) {
          setUpdateFailure({
            kind: "activation",
            code: undefined,
            detail: result.activation_error,
          });
        }
        return result;
      })
      .catch((cause: unknown) => {
        // #2088: an update that changes what the plugin is to the instance
        // is refused until the administrator confirms it.
        const reasons = confirmBlueprint ? null : updateRefusalReasons(cause);
        if (reasons) {
          setUpdateReasons(reasons);
          setUpdateExtras(updateRefusalExtras(cause));
          setArmUpdate(true);
          return;
        }
        setUpdateFailure({
          kind: "error",
          error: cause,
          ...(storeError(cause) ? { what: storeError(cause) } : {}),
        });
      });
    await onReload();
    setUpdating(false);
    onUpdatingChange?.(false);
  };

  const clone = async () => {
    setCloning(true);
    setCloneError(null);
    await cloneBuilderDraftFromInstalled(plugin.id)
      .then((result) => {
        if (result.ok) {
          router.push(
            `/capabilities/builder/${encodeURIComponent(result.draftId)}`,
          );
        } else {
          setCloneError({
            what: result.message,
            todo: t(`edit.hint_${result.reason}`),
          });
        }
        return result;
      })
      .catch((cause: unknown) =>
        setCloneError({
          what: cause instanceof Error ? cause.message : String(cause),
        }),
      );
    setCloning(false);
  };

  const uninstall = async () => {
    await uninstallPlugin(plugin.id);
    if (alsoDelete) {
      const deleted = await deleteUploadedPackage(plugin.id)
        .then(() => true)
        .catch((cause: unknown) => {
          if (cause instanceof ApiError && cause.status === 404) return false;
          return false;
        });
      if (deleted) {
        router.push("/capabilities/plugins");
        return;
      }
    }
    await onReload();
  };

  const removePackage = async () => {
    await deleteUploadedPackage(plugin.id);
    router.push("/capabilities/plugins");
  };

  const items: MenuItem[] = [
    ...(plugin.install_state === "installed" &&
    detail.has_builder_draft === true
      ? [
          {
            label: t("edit.in_builder"),
            disabled: cloning,
            onSelect: () => void clone(),
          },
        ]
      : []),
    ...(installed && plugin.admin_ui_path
      ? [
          {
            label: t(adminOpen ? "admin_ui.close" : "admin_ui.open"),
            onSelect: onToggleAdmin,
          },
        ]
      : []),
    ...(installed && !locked
      ? [
          {
            label: t("uninstall.action"),
            danger: true,
            onSelect: () => setArmed("uninstall"),
          },
        ]
      : []),
    ...(!installed && plugin.removable_package
      ? [
          {
            label: t("remove_package.action"),
            danger: true,
            onSelect: () => setArmed("remove"),
          },
        ]
      : []),
  ];

  const signature = plugin.signed
    ? plugin.signed_by
      ? t("meta.signed_by", { name: plugin.signed_by })
      : t("meta.signed")
    : t("meta.unsigned");

  return (
    <Stack gap={12}>
      <header className="flex flex-col gap-12">
        <Breadcrumbs
          items={[
            { label: t("breadcrumb.capabilities") },
            { label: t("title.list"), href: "/capabilities/plugins" },
          ]}
        />
        <div className="flex flex-wrap items-center gap-16">
          <Monogram size={52}>{deriveInitials(plugin.name)}</Monogram>
          <div className="flex min-w-0 flex-1 flex-col gap-6">
            <h1
              ref={heading}
              className="m-0 text-28 leading-[1.2] font-light tracking-[-0.5px] text-ink"
            >
              {plugin.name}
            </h1>
            <div className="flex flex-wrap items-center gap-16">
              <Code color="meta">{plugin.id}</Code>
              <Status tone={status.tone}>{status.label}</Status>
              <span className="text-13 text-meta">
                {plugin.version} · {signature}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-8">
            {installed && (
              <Button loading={testing} onClick={() => void test()}>
                {t("connection.test")}
              </Button>
            )}
            {plugin.install_state === "update-available" &&
              plugin.available_version && (
                <Button
                  variant="primary"
                  icon="download-alt"
                  loading={updating}
                  onClick={() => void update()}
                >
                  {t("update.to", { version: plugin.available_version })}
                </Button>
              )}
            {!installed && detail.install_available && (
              <Button
                variant="primary"
                icon="download-alt"
                href={`${pluginHref(plugin.id)}/install`}
              >
                {t("install.now")}
              </Button>
            )}
            {items.length > 0 && (
              <Menu items={items} label={t("button.more_actions")} />
            )}
          </div>
        </div>
        {situation && (
          <p className="m-0 max-w-[46ch] text-22 leading-[1.3] font-light tracking-[-0.3px] text-ink">
            <span className="text-meta">{situation.context}</span>
            {situation.attention && <> {situation.attention}</>}
          </p>
        )}
      </header>
      {connection && (
        <Stack gap={4}>
          <Status tone={VERDICT_TONE[connection.verdict]}>
            {t(`connection.${connection.verdict}`)}
          </Status>
          {connection.detail && <Hint>{connection.detail}</Hint>}
        </Stack>
      )}
      {updating && <ProgressBeam label={t("update.running")} />}
      {updateFailure?.kind === "activation" && (
        <ActivationNotice
          lead={t("update.not_started")}
          code={updateFailure.code}
          detail={updateFailure.detail}
        />
      )}
      {updateFailure?.kind === "error" && (
        <ErrorBlock error={updateFailure.error} what={updateFailure.what} />
      )}
      {cloneError && (
        <ErrorBlock what={cloneError.what} todo={cloneError.todo} />
      )}
      {locked && <Hint>{t("uninstall.blocked_by_policy")}</Hint>}
      <ConfirmAction
        level={shield ? 2 : 1}
        tone={shield ? "down" : "warn"}
        title={t("uninstall.title", { name: plugin.name })}
        confirmLabel={t(
          alsoDelete ? "uninstall.confirm_delete" : "uninstall.confirm",
        )}
        acknowledgeLabel={t("uninstall.acknowledge_shield")}
        trigger={({ start }) => (
          <ArmOn
            armed={armed === "uninstall"}
            start={start}
            onArmed={() => setArmed(null)}
          />
        )}
        onConfirm={uninstall}
      >
        <Stack>
          <span>{t("uninstall.body")}</span>
          <UninstallDataSummary pluginId={plugin.id} />
          {shield && (
            <InlineNotice tone="down" title={t("uninstall.shield_title")}>
              {t("uninstall.shield_body")}
            </InlineNotice>
          )}
          {plugin.built_in_uninstall ? (
            <span>
              {t(
                plugin.built_in_uninstall === "persistent"
                  ? "uninstall.built_in_persistent"
                  : "uninstall.built_in_reinstalled",
                { name: plugin.name },
              )}
            </span>
          ) : (
            <Checkbox
              checked={alsoDelete}
              label={t("uninstall.delete_package")}
              description={t("uninstall.delete_package_hint")}
              onChange={(event) => setAlsoDelete(event.target.checked)}
            />
          )}
        </Stack>
      </ConfirmAction>
      <ConfirmAction
        level={updateReasons?.includes("moves_database") ? 2 : 1}
        tone="warn"
        title={t("update_confirm.title", {
          name: plugin.name,
          version: plugin.available_version ?? "",
        })}
        confirmLabel={t("update_confirm.yes")}
        acknowledgeLabel={t("update_confirm.acknowledge")}
        trigger={({ start }) => (
          <ArmOn
            armed={armUpdate}
            start={start}
            onArmed={() => setArmUpdate(false)}
          />
        )}
        onConfirm={() => update(true)}
      >
        <UpdateReasonList
          reasons={updateReasons ?? []}
          extras={updateExtras}
          installedRequiresIngestOff={
            plugin.permissions_summary.turn_uploads
              ?.requires_upload_ingest_off === true
          }
        />
      </ConfirmAction>
      <ConfirmAction
        level={2}
        tone="down"
        title={t("remove_package.title", { name: plugin.name })}
        confirmLabel={t("remove_package.confirm")}
        acknowledgeLabel={t("remove_package.acknowledge")}
        trigger={({ start }) => (
          <ArmOn
            armed={armed === "remove"}
            start={start}
            onArmed={() => setArmed(null)}
          />
        )}
        onConfirm={removePackage}
      >
        {t("remove_package.body")}
      </ConfirmAction>
    </Stack>
  );
}
