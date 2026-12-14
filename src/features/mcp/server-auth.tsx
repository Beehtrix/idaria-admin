"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useEffect, useRef, useState } from "react";

import {
  Button,
  ConfirmAction,
  CopyValue,
  DegradedSection,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  Row,
  SecretInput,
  Segmented,
  Stack,
  Status,
  TextInput,
  TextLink,
} from "@/components/ui";
import {
  authorizeMcpServer,
  disconnectMcpServer,
  type McpAuthStatus,
  type McpRevocationOutcome,
  type McpServerNode,
  type McpSignInMode,
  setMcpOAuthClient,
  setMcpServerSignInMode,
} from "@/lib/core/agent-builder";
import type { Resource } from "@/lib/use-resource";

import { McpError } from "./mcp-error";
import { safeHttpUrl } from "./mcp-lib";
import { ServiceSignInModeConfirm } from "./service-sign-in-mode-confirm";

const LABEL = "text-13 font-medium text-meta";

export function ServerAuth({
  server,
  auth,
  onConnected,
  hideAcquisition = false,
}: {
  server: McpServerNode;
  auth: Resource<McpAuthStatus>;
  onConnected: () => void;
  /** Hides how the client was obtained (a detail for the MCP page, not a wizard). */
  hideAcquisition?: boolean;
}) {
  const t = useTranslations("mcp");
  const status = auth.data;
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [askedClient, setAskedClient] = useState(false);
  // A link, not a popup: `window.open` after an await gets blocked.
  const [authorizeUrl, setAuthorizeUrl] = useState<string>();
  const [issuerOverride, setIssuerOverride] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [revocation, setRevocation] = useState<McpRevocationOutcome | null>(
    null,
  );

  const connected = status?.connected ?? false;
  useEffect(() => {
    if (!authorizeUrl || connected) return undefined;
    const onFocus = () => void auth.reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
    // `reload` is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorizeUrl, connected]);

  const wasConnected = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (wasConnected.current === false && connected) onConnected();
    wasConnected.current = status?.connected;
    // Only the change to connected counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.connected]);

  if (auth.error && !status) {
    return (
      <DegradedSection
        title={t("auth.title")}
        reason={t("error.auth_status_failed")}
        onRetry={() => void auth.reload()}
      />
    );
  }
  if (!status || server.transport === "stdio") return <div />;
  // "Not protected" can also mean the server's metadata did not answer in time,
  // so this stays visible: otherwise the way to connect silently disappears.
  if (!status.protected) {
    return (
      <Stack gap={10} className="min-w-0">
        <span className={LABEL}>{t("auth.title")}</span>
        <Status tone="neutral">{t("auth.not_detected")}</Status>
        <Hint>{t("auth.not_detected_hint")}</Hint>
        <Row gap={14}>
          <Button size={32} onClick={() => void auth.reload()}>
            {t("button.check_status")}
          </Button>
        </Row>
      </Stack>
    );
  }

  const host = status.issuerHost ?? status.issuer;
  const issuer = status.issuer ?? issuerOverride;
  const link = safeHttpUrl(authorizeUrl);
  const showClientForm =
    !connected && !link && (status.needsClient || askedClient);
  // MCP-27 — under `service` one authorization serves every caller.
  const shared = (status.signInMode ?? server.signInMode) === "service";

  const connect = async () => {
    setBusy(true);
    setError(undefined);
    setRevocation(null);
    await authorizeMcpServer(server.id)
      .then((result) => {
        if (result.needsClient) {
          setAskedClient(true);
          setIssuerOverride(result.issuer ?? null);
        } else if (result.authorizeUrl) {
          setAskedClient(false);
          setAuthorizeUrl(result.authorizeUrl);
        }
        return result;
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  const saveClient = async () => {
    if (!issuer) return;
    setBusy(true);
    setError(undefined);
    await setMcpOAuthClient(issuer, clientId.trim(), clientSecret.trim())
      .then(async () => {
        setClientId("");
        setClientSecret("");
        setAskedClient(false);
        await auth.reload();
        await connect();
        return issuer;
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  const disconnect = async () => {
    setBusy(true);
    setError(undefined);
    setAuthorizeUrl(undefined);
    setRevocation(null);
    await disconnectMcpServer(server.id)
      .then(async (result) => {
        setRevocation(result?.revocation ?? null);
        await auth.reload();
        return result;
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  const connectButton = shared ? (
    <ConfirmAction
      level={1}
      tone="warn"
      title={t("auth.shared_connect_title", { name: server.name })}
      confirmLabel={t("button.connect")}
      confirmVariant="primary"
      onConfirm={connect}
      trigger={({ start }) => (
        <Button size={32} loading={busy} onClick={start}>
          {t("button.connect")}
        </Button>
      )}
    >
      {t("auth.shared_connect_body")}
    </ConfirmAction>
  ) : (
    <Button size={32} loading={busy} onClick={() => void connect()}>
      {t("button.connect")}
    </Button>
  );

  // Saving the client starts the sign-in at once, so under `service` it asks
  // like Connect does.
  const saveDisabled = !clientId.trim() || !issuer;
  const saveButton = shared ? (
    <ConfirmAction
      level={1}
      tone="warn"
      title={t("auth.shared_connect_title", { name: server.name })}
      confirmLabel={t("button.save_and_connect")}
      confirmVariant="primary"
      onConfirm={saveClient}
      trigger={({ start }) => (
        <Button
          variant="primary"
          size={32}
          loading={busy}
          disabled={saveDisabled}
          onClick={start}
        >
          {t("button.save_and_connect")}
        </Button>
      )}
    >
      {t("auth.shared_connect_body")}
    </ConfirmAction>
  ) : (
    <Button
      variant="primary"
      size={32}
      loading={busy}
      disabled={saveDisabled}
      onClick={() => void saveClient()}
    >
      {t("button.save_and_connect")}
    </Button>
  );

  const disconnectButton = shared ? (
    <ConfirmAction
      level={1}
      tone="warn"
      title={t("auth.shared_disconnect_title", { name: server.name })}
      confirmLabel={t("button.disconnect")}
      onConfirm={disconnect}
      trigger={({ start }) => (
        <Button variant="ghost" size={32} loading={busy} onClick={start}>
          {t("button.disconnect")}
        </Button>
      )}
    >
      {t("auth.shared_disconnect_body")}
    </ConfirmAction>
  ) : (
    <Button
      variant="ghost"
      size={32}
      loading={busy}
      onClick={() => void disconnect()}
    >
      {t("button.disconnect")}
    </Button>
  );

  return (
    <Stack gap={10} className="min-w-0">
      <span className={LABEL}>{t("auth.title")}</span>
      {connected ? (
        <Status tone="ok">{t("auth.connected")}</Status>
      ) : (
        <Status tone="warn">
          {status.tokenInvalid
            ? t(`auth.token_invalid_${status.tokenInvalid}`)
            : t("auth.not_connected")}
        </Status>
      )}
      {shared && <Hint>{t("auth.shared_hint")}</Hint>}
      {/* A failed reload keeps the old status: say it may be out of date. */}
      {Boolean(auth.error) && <Hint>{t("auth.status_stale")}</Hint>}
      {/* The receipt speaks for the finished Disconnect, so it stays hidden
          once a refresh reads the server connected again. */}
      {(!connected || Boolean(auth.error)) &&
        revocation &&
        revocation !== "not_connected" && (
          <Hint>{t(`auth.revocation_${revocation}`)}</Hint>
        )}
      {!hideAcquisition &&
        status.acquisitionMode &&
        status.acquisitionMode !== "stored" && (
          <Hint>{t(`auth.mode_${status.acquisitionMode}`)}</Hint>
        )}

      {status.cimdSupported && status.acquisitionMode !== "cimd" && (
        <Hint>
          {t("auth.cimd_unreachable")}
          {status.cimdBlockedReason &&
            ` ${t("auth.cimd_reason", { reason: status.cimdBlockedReason })}`}
        </Hint>
      )}

      {showClientForm && (
        <>
          <Hint>{t("auth.client_needed")}</Hint>
          {status.redirectUri && (
            <CopyValue
              value={status.redirectUri}
              label={t("auth.copy_redirect")}
            />
          )}
          <Field label={t("auth.client_id")}>
            <TextInput
              mono
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
            />
          </Field>
          <Field
            label={t("auth.client_secret")}
            qualifier={t("auth.client_secret_qualifier")}
            hint={t("auth.client_secret_hint")}
          >
            <SecretInput
              value={clientSecret}
              onChange={(event) => setClientSecret(event.target.value)}
            />
            {!clientSecret && <Hint>{t("auth.client_secret_unset")}</Hint>}
          </Field>
        </>
      )}

      {!connected &&
        !showClientForm &&
        !link &&
        (status.acquisitionMode === "cimd" || status.brokered || host) && (
          <Hint>
            {status.acquisitionMode === "cimd"
              ? t("auth.hint_cimd")
              : status.brokered
                ? t("auth.hint_brokered")
                : t("auth.hint_delegated", { host: host ?? "" })}
          </Hint>
        )}

      <Row gap={14}>
        {connected && disconnectButton}
        {showClientForm && saveButton}
        {!connected && !showClientForm && !link && connectButton}
        {!connected && link && (
          <>
            <TextLink href={link} external icon="external">
              {host
                ? t("auth.continue_login", { host })
                : t("auth.continue_login_unknown")}
            </TextLink>
            <Button
              variant="ghost"
              size={32}
              onClick={() => void auth.reload()}
            >
              {t("button.check_status")}
            </Button>
          </>
        )}
      </Row>
      {!connected && link && <Hint>{t("auth.after_login")}</Hint>}
      {Boolean(error) && <McpError error={error} />}
    </Stack>
  );
}

export function ServerSignInMode({
  server,
  signInMode,
  identityResolved,
  onChanged,
  explain,
}: {
  server: McpServerNode;
  signInMode: McpSignInMode;
  identityResolved: boolean | undefined;
  onChanged: () => Promise<void>;
  /** Replaces the default line under the switch (the wizard says it plainly). */
  explain?: ReactNode;
}) {
  const t = useTranslations("mcp");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [reloadError, setReloadError] = useState<unknown>();

  // The switch is stored once the PUT answered; a failed reload afterwards is
  // a stale view, not a failed switch.
  const reload = async () => {
    await onChanged().catch((cause: unknown) => setReloadError(cause));
  };

  const toPerUser = async () => {
    setBusy(true);
    await setMcpServerSignInMode(server.id, "per_user")
      .then(reload)
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  const toService = () =>
    setMcpServerSignInMode(server.id, "service", { confirm: true }).then(() => {
      void reload();
    });

  return (
    <Stack gap={10} className="min-w-0">
      <span className={LABEL}>{t("sign_in_mode.title")}</span>
      <ServiceSignInModeConfirm
        serverName={server.name}
        onConfirm={toService}
        trigger={({ start, busy: confirming }) => (
          <Segmented<McpSignInMode>
            aria-label={t("sign_in_mode.title")}
            value={signInMode}
            onChange={(next) => {
              if (busy || confirming || next === signInMode) return;
              setError(undefined);
              setReloadError(undefined);
              if (next === "service") start();
              else void toPerUser();
            }}
            options={[
              { value: "per_user", label: t("sign_in_mode.per_user") },
              { value: "service", label: t("sign_in_mode.service") },
            ]}
          />
        )}
      />
      <Hint>
        {explain ??
          (signInMode === "per_user"
            ? t("sign_in_mode.per_user_text")
            : t("sign_in_mode.service_text"))}
      </Hint>
      {signInMode === "per_user" && identityResolved === false && (
        <InlineNotice
          tone="warn"
          title={t("sign_in_mode.no_identity_title", { server: server.name })}
        >
          {t("sign_in_mode.no_identity_text")}
        </InlineNotice>
      )}
      {Boolean(error) && <McpError error={error} />}
      {Boolean(reloadError) && (
        <ErrorBlock
          error={reloadError}
          what={t("sign_in_mode.reload_failed")}
          onRetry={() => {
            setReloadError(undefined);
            void reload();
          }}
        />
      )}
    </Stack>
  );
}
