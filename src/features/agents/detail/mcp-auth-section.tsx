"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useCallback, useEffect, useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Hint,
  Row,
  SecretInput,
  Stack,
  Status,
  TextInput,
  TextLink,
} from "@/components/ui";
import {
  authorizeMcpServer,
  disconnectMcpServer,
  getMcpAuthStatus,
  type McpAuthStatus,
  setMcpOAuthClient,
} from "@/lib/core/agent-builder";

const MODE_KEY = {
  cimd: "mode_cimd",
  dcr: "mode_dcr",
  manual: "mode_manual",
} as const;

/** OAuth connection of a protected server. SignInMode stays read-only here. */
export function McpAuthSection({
  serverId,
  signInMode,
  manage,
}: {
  serverId: string;
  signInMode: string;
  manage: ReactNode;
}) {
  const t = useTranslations("agents");
  const [status, setStatus] = useState<McpAuthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const [showClient, setShowClient] = useState(false);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [authorizeUrl, setAuthorizeUrl] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    await getMcpAuthStatus(serverId)
      .then((next) => setStatus(next))
      .catch((cause: unknown) => setError(cause));
  }, [serverId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const connected = status?.connected ?? false;
  useEffect(() => {
    if (!authorizeUrl || connected) return;
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [authorizeUrl, connected, refresh]);

  if (!status?.protected) {
    return (
      <Row gap={14}>
        <Hint>{signInMode}</Hint>
        {manage}
      </Row>
    );
  }

  async function connect() {
    setBusy(true);
    setError(undefined);
    await authorizeMcpServer(serverId)
      .then((result) => {
        if (result.needsClient) setShowClient(true);
        else if (result.authorizeUrl) setAuthorizeUrl(result.authorizeUrl);
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  }

  async function disconnect() {
    setBusy(true);
    setError(undefined);
    await disconnectMcpServer(serverId)
      .then(() => {
        setAuthorizeUrl(null);
        return refresh();
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  }

  async function saveClient() {
    if (!status?.issuer || !clientId.trim()) return;
    setBusy(true);
    setError(undefined);
    await setMcpOAuthClient(status.issuer, clientId.trim(), clientSecret.trim())
      .then(async () => {
        setShowClient(false);
        setClientId("");
        setClientSecret("");
        await refresh();
        await connect();
      })
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  }

  const host = status.issuerHost ?? status.issuer ?? "";
  const modeKey =
    status.acquisitionMode && status.acquisitionMode !== "stored"
      ? MODE_KEY[status.acquisitionMode]
      : null;

  return (
    <Stack gap={8}>
      <Row gap={14}>
        <Status tone={status.connected ? "ok" : "warn"}>
          {t(
            status.connected ? "mcp_auth.connected" : "mcp_auth.not_connected",
          )}
        </Status>
        <Hint>
          {modeKey ? `${t(`mcp_auth.${modeKey}`)} · ${signInMode}` : signInMode}
        </Hint>
        {manage}
        {status.connected ? (
          <Button
            size={32}
            variant="ghost"
            disabled={busy}
            onClick={() => void disconnect()}
          >
            {t("mcp_auth.disconnect")}
          </Button>
        ) : (
          <Button size={32} loading={busy} onClick={() => void connect()}>
            {t("mcp_auth.connect")}
          </Button>
        )}
      </Row>
      {!status.connected && status.brokered && (
        <Hint>{t("mcp_auth.hint_brokered")}</Hint>
      )}
      {!status.connected && !status.brokered && !status.needsClient && host && (
        <Hint>{t("mcp_auth.hint_delegated", { host })}</Hint>
      )}
      {status.cimdSupported && status.cimdBlockedReason && (
        <Hint>
          {t("mcp_auth.cimd_unreachable")}{" "}
          {t("mcp_auth.cimd_unreachable_reason")}: {status.cimdBlockedReason}
        </Hint>
      )}
      {(showClient || status.needsClient) && !status.connected && (
        <Stack gap={8}>
          <Hint>{t("mcp_auth.needs_client_why", { host })}</Hint>
          {status.redirectUri && (
            <Hint>
              {t("mcp_auth.redirect_uri")}:{" "}
              <span className="font-mono text-text">{status.redirectUri}</span>
            </Hint>
          )}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-10">
            <Field label={t("mcp_auth.client_id")}>
              <TextInput
                mono
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
              />
            </Field>
            <Field label={t("mcp_auth.client_secret")}>
              <SecretInput
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
              />
            </Field>
          </div>
          <div>
            <Button
              size={32}
              disabled={!clientId.trim()}
              loading={busy}
              onClick={() => void saveClient()}
            >
              {t("mcp_auth.save_client_and_connect")}
            </Button>
          </div>
        </Stack>
      )}
      {authorizeUrl && !status.connected && (
        <Row gap={12}>
          <TextLink href={authorizeUrl} external>
            {t("mcp_auth.continue_login", { host })}
          </TextLink>
          <Hint>{t("mcp_auth.after_login_hint")}</Hint>
          <TextLink onClick={() => void refresh()}>
            {t("mcp_auth.check_status")}
          </TextLink>
        </Row>
      )}
      {error !== undefined && <ErrorBlock error={error} />}
    </Stack>
  );
}
