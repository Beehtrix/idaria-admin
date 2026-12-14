"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  Modal,
  Pane,
  Row,
  SecretInput,
  Skeleton,
  Stack,
  Status,
  TextInput,
  TextLink,
} from "@/components/ui";
import { ServiceSignInModeConfirm } from "@/features/mcp/service-sign-in-mode-confirm";
import {
  authorizeMcpServer,
  disconnectMcpServer,
  getMcpAuthStatus,
  type McpAuthStatus,
  setMcpOAuthClient,
  setMcpServerSignInMode,
} from "@/lib/core/agent-builder";

import type { McpAuthRequired } from "./chat-model";

function ClientForm({
  status,
  busy,
  onSave,
}: {
  status: McpAuthStatus;
  busy: boolean;
  onSave: (clientId: string, clientSecret: string) => void;
}) {
  const t = useTranslations("workbench");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const host = status.issuerHost ?? status.issuer ?? "?";
  return (
    <Pane pad={16} gap={12} title={t("mcp.client_title")}>
      <Stack>
        <Hint>{t("mcp.client_why", { host })}</Hint>
        {status.redirectUri && (
          <Hint>
            {t("mcp.redirect_uri")}{" "}
            <Code size={12} color="text">
              {status.redirectUri}
            </Code>
          </Hint>
        )}
        <Field label={t("mcp.client_id")} required>
          <TextInput
            mono
            autoComplete="off"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
          />
        </Field>
        <Field label={t("mcp.client_secret")}>
          <SecretInput
            autoComplete="off"
            value={clientSecret}
            onChange={(event) => setClientSecret(event.target.value)}
          />
        </Field>
        <Row>
          <Button
            size={32}
            variant="primary"
            loading={busy}
            disabled={clientId.trim() === ""}
            onClick={() => onSave(clientId.trim(), clientSecret.trim())}
          >
            {t("mcp.save_client")}
          </Button>
        </Row>
      </Stack>
    </Pane>
  );
}

function SignInMode({
  status,
  serverName,
  busy,
  onToService,
  onToUser,
}: {
  status: McpAuthStatus;
  serverName: string;
  busy: boolean;
  /** Sends the confirmed switch; resolves once the kernel stored it. */
  onToService: () => Promise<unknown>;
  onToUser: () => void;
}) {
  const t = useTranslations("workbench");
  const perUser = status.signInMode === "per_user";
  return (
    <Stack gap={6}>
      <Row gap={8}>
        <span className="text-13 text-ink">
          {t("mcp.sign_in_mode")}:{" "}
          {t(perUser ? "mcp.sign_in_mode_user" : "mcp.sign_in_mode_service")}
        </span>
        {perUser ? (
          <ServiceSignInModeConfirm
            serverName={serverName}
            onConfirm={onToService}
            trigger={({ start, busy: confirming }) => (
              <Button
                size={32}
                variant="ghost"
                disabled={busy || confirming}
                onClick={start}
              >
                {t("mcp.to_service")}
              </Button>
            )}
          />
        ) : (
          <Button size={32} variant="ghost" disabled={busy} onClick={onToUser}>
            {t("mcp.to_user")}
          </Button>
        )}
      </Row>
      <Hint>
        {t(
          perUser
            ? "mcp.sign_in_mode_user_why"
            : "mcp.sign_in_mode_service_why",
        )}
      </Hint>
      {perUser && status.identityResolved === false && (
        <Status tone="warn">{t("mcp.identity_missing")}</Status>
      )}
    </Stack>
  );
}

function ConnectBody({
  serverId,
  serverName,
}: {
  serverId: string;
  serverName: string;
}) {
  const t = useTranslations("workbench");
  const [status, setStatus] = useState<McpAuthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const [clientForm, setClientForm] = useState(false);
  const [authorizeUrl, setAuthorizeUrl] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    await getMcpAuthStatus(serverId)
      .then((next) => {
        setStatus(next);
        return next;
      })
      .catch((cause: unknown) => setError(cause));
  }, [serverId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The login finishes in the provider's tab; look again on return.
  const connected = status?.connected ?? false;
  useEffect(() => {
    if (!authorizeUrl || connected) return undefined;
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [authorizeUrl, connected, refresh]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    await action()
      .then((result) => result)
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  const connect = async () => {
    const result = await authorizeMcpServer(serverId);
    if (result.needsClient) setClientForm(true);
    else if (result.authorizeUrl) setAuthorizeUrl(result.authorizeUrl);
  };

  const saveClient = async (clientId: string, clientSecret: string) => {
    if (!status?.issuer) return;
    await setMcpOAuthClient(status.issuer, clientId, clientSecret);
    setClientForm(false);
    await refresh();
    await connect();
  };

  // ADR-0208 — only the dialog sends `confirm: true`; a refusal stays in it.
  // After the switch is stored, a failed status read shows below as usual.
  const toService = () =>
    setMcpServerSignInMode(serverId, "service", { confirm: true }).then(() => {
      setError(undefined);
      void refresh();
    });

  const toUser = async () => {
    await setMcpServerSignInMode(serverId, "per_user");
    await refresh();
  };

  if (!status) {
    return error ? (
      <ErrorBlock error={error} onRetry={() => void refresh()} />
    ) : (
      <Skeleton height={40} />
    );
  }
  if (!status.protected) return <Hint>{t("mcp.not_protected")}</Hint>;
  const host = status.issuerHost ?? status.issuer ?? "?";

  return (
    <Stack>
      <Row gap={8}>
        <Status tone={status.connected ? "ok" : "warn"}>
          {t(status.connected ? "mcp.connected" : "mcp.not_connected")}
        </Status>
        {status.connected ? (
          <Button
            size={32}
            variant="ghost"
            loading={busy}
            onClick={() =>
              void run(async () => {
                await disconnectMcpServer(serverId);
                await refresh();
              })
            }
          >
            {t("mcp.disconnect")}
          </Button>
        ) : (
          <Button size={32} loading={busy} onClick={() => void run(connect)}>
            {t("mcp.authorize")}
          </Button>
        )}
      </Row>
      {!status.connected && !clientForm && (
        <Hint>
          {status.acquisitionMode === "cimd" || status.brokered
            ? t("mcp.hint_brokered")
            : t("mcp.hint_delegated", { host })}
        </Hint>
      )}
      {authorizeUrl && !status.connected && (
        <Stack gap={6}>
          <TextLink href={authorizeUrl} external icon="external">
            {t("mcp.continue_login", { host })}
          </TextLink>
          <Hint>{t("mcp.after_login")}</Hint>
          <TextLink className="self-start" onClick={() => void refresh()}>
            {t("mcp.check_status")}
          </TextLink>
        </Stack>
      )}
      {clientForm && (
        <ClientForm
          status={status}
          busy={busy}
          onSave={(id, secret) => void run(() => saveClient(id, secret))}
        />
      )}
      {status.signInMode && (
        <SignInMode
          status={status}
          serverName={serverName}
          busy={busy}
          onToService={toService}
          onToUser={() => void run(toUser)}
        />
      )}
      {Boolean(error) && <ErrorBlock error={error} />}
    </Stack>
  );
}

/** One card per server. Connecting happens right here, in the chat. */
export function McpAuthCard({ auth }: { auth: McpAuthRequired }) {
  const t = useTranslations("workbench");
  const [open, setOpen] = useState(false);
  return (
    <>
      <InlineNotice
        tone="warn"
        title={t("mcp.required")}
        actions={
          <Button size={32} onClick={() => setOpen(true)}>
            {t("mcp.connect", { server: auth.server })}
          </Button>
        }
      >
        {t("mcp.required_body", { server: auth.server })}
      </InlineNotice>
      {open && (
        <Modal
          open
          width={520}
          onClose={() => setOpen(false)}
          title={t("mcp.connect", { server: auth.server })}
          description={t("mcp.modal_body", { server: auth.server })}
          footer={
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t("button.close")}
            </Button>
          }
        >
          <ConnectBody serverId={auth.serverId} serverName={auth.server} />
        </Modal>
      )}
    </>
  );
}
