"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  Button,
  CopyValue,
  DeviceCodeFlow,
  type DeviceCodeState,
  DeviceCodeStatus,
  ErrorBlock,
  Fact,
  FactGrid,
  Hint,
  InlineNotice,
  Pane,
  Prose,
  SectionHeader,
  Skeleton,
  Stack,
  Status,
  TextLink,
} from "@/components/ui";
import {
  DEFAULT_POLL_INTERVAL_SECONDS,
  type DeviceCodePendingView,
  getTeamsSignInStatus,
  parseTeamsSignInErrorCode,
  pollTeamsSignIn,
  revokeTeamsSignIn,
  startTeamsSignIn,
  type TeamsSignInStateView,
} from "@/lib/core/teams-sign-in";
import { useResource } from "@/lib/use-resource";

import { useErrorText } from "../shared/use-error-text";

const GIVE_UP_MS = 20 * 60 * 1000;
const MIN_INTERVAL_SECONDS = 5;

type Ending = { state: "expired" | "denied"; reason: string | null };

function SignedIn({
  signIn,
  busy,
  onSignOut,
}: {
  signIn: TeamsSignInStateView;
  busy: boolean;
  onSignOut: () => void;
}) {
  const t = useTranslations("teams");
  const format = useFormatter();
  const when = (value: string) =>
    format.dateTime(new Date(value), {
      dateStyle: "medium",
      timeStyle: "short",
    });
  const who =
    signIn.account?.displayName ??
    signIn.account?.username ??
    t("sign_in.signed_in.unknown_account");

  return (
    <Pane
      title={<DeviceCodeStatus state="success" />}
      actions={
        <Button size={32} variant="ghost" loading={busy} onClick={onSignOut}>
          {t("sign_in.sign_out")}
        </Button>
      }
      pad={20}
      gap={16}
    >
      <Stack gap={16}>
        <Stack gap={4}>
          <span className="text-15 font-medium text-ink">
            {t("sign_in.signed_in.as", { who })}
          </span>
          {signIn.account?.username &&
            signIn.account.username !== signIn.account.displayName && (
              <Hint>{signIn.account.username}</Hint>
            )}
          <Hint>{t("sign_in.signed_in.self_renewing")}</Hint>
        </Stack>
        <FactGrid columns={3}>
          <Fact label={t("sign_in.signed_in.since")}>
            {signIn.signedInAt ? when(signIn.signedInAt) : "–"}
          </Fact>
          <Fact label={t("sign_in.signed_in.tenant")}>
            {signIn.tenantId ? (
              <CopyValue
                value={signIn.tenantId}
                label={t("sign_in.signed_in.tenant")}
              />
            ) : (
              "–"
            )}
          </Fact>
          <Fact label={t("sign_in.signed_in.scopes")}>
            <span className="font-mono text-12 wrap-anywhere">
              {signIn.scopes.join(", ") || "–"}
            </span>
          </Fact>
        </FactGrid>
        <details>
          <summary className="cursor-pointer text-13 font-medium text-ink">
            {t("sign_in.signed_in.technical_heading")}
          </summary>
          <div className="mt-10 flex flex-col gap-8">
            {signIn.expiresAt && (
              <Fact label={t("sign_in.signed_in.token_expires")}>
                {when(signIn.expiresAt)}
              </Fact>
            )}
            <Hint>{t("sign_in.signed_in.token_expires_hint")}</Hint>
            {signIn.accessTokenStale && (
              <Hint>{t("sign_in.signed_in.stale_note")}</Hint>
            )}
          </div>
        </details>
      </Stack>
    </Pane>
  );
}

export function TeamsSignInSection() {
  const t = useTranslations("teams");
  const errorText = useErrorText("sign_in.errors", "teams");
  const status = useResource(() => getTeamsSignInStatus());
  const [flow, setFlow] = useState<DeviceCodePendingView | null>(null);
  const [ending, setEnding] = useState<Ending | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedAt = useRef<number | null>(null);

  const { data, reload } = status;
  const pending = flow ?? data?.pending ?? null;

  // A flow that is already running on the server resumes on open.
  useEffect(() => {
    if (pending && startedAt.current === null) startedAt.current = Date.now();
  }, [pending]);

  const poll = useCallback(async (): Promise<DeviceCodeState> => {
    if (
      startedAt.current !== null &&
      Date.now() - startedAt.current > GIVE_UP_MS
    ) {
      setEnding({ state: "expired", reason: null });
      return "expired";
    }
    const result = await pollTeamsSignIn()
      .then((value) => value)
      .catch(() => null);
    if (result === null) return "running";
    switch (result.status) {
      case "pending":
        return "running";
      case "succeeded":
        await reload();
        return "success";
      case "expired":
        setEnding({ state: "expired", reason: result.reason });
        return "expired";
      case "declined":
        setEnding({ state: "denied", reason: result.reason });
        return "denied";
      case "no_flow":
        setEnding({ state: "expired", reason: null });
        return "expired";
    }
  }, [reload]);

  function settle() {
    setFlow(null);
    startedAt.current = null;
    void reload();
  }

  async function start() {
    setBusy(true);
    setError(null);
    setEnding(null);
    await startTeamsSignIn()
      .then((next) => {
        startedAt.current = Date.now();
        setFlow(next);
        return next === null ? reload() : undefined;
      })
      .catch((cause: unknown) => setError(errorText(cause)));
    setBusy(false);
  }

  async function signOut() {
    setBusy(true);
    setError(null);
    await revokeTeamsSignIn()
      .then(() => reload())
      .catch((cause: unknown) => setError(errorText(cause)));
    setBusy(false);
  }

  const loadCode = parseTeamsSignInErrorCode(status.error);
  const interval = Math.max(
    pending?.intervalSeconds ?? DEFAULT_POLL_INTERVAL_SECONDS,
    MIN_INTERVAL_SECONDS,
  );

  return (
    <section id="teams" className="flex scroll-mt-24 flex-col gap-12">
      <SectionHeader title={t("page.title")} description={t("sign_in.why")} />
      {status.error !== undefined && !data ? (
        loadCode === "teams_sign_in_unavailable" ||
        loadCode === "teams_provisioner_unavailable" ||
        loadCode === "delegated_sign_in_unsupported" ? (
          <InlineNotice tone="warn" title={errorText(status.error)} />
        ) : (
          <ErrorBlock
            title={t("page.load_error")}
            what={errorText(status.error)}
            error={status.error}
            onRetry={() => void reload()}
          />
        )
      ) : !data ? (
        <Skeleton height={220} />
      ) : !data.supported ? (
        <InlineNotice
          tone="warn"
          title={
            data.unsupportedReason
              ? t(`sign_in.errors.${data.unsupportedReason}`)
              : t("sign_in.unsupported")
          }
        >
          <div className="mt-6">
            <Button size={32} disabled>
              {t("sign_in.start")}
            </Button>
          </div>
        </InlineNotice>
      ) : data.signIn.signedIn && !pending ? (
        <SignedIn
          signIn={data.signIn}
          busy={busy}
          onSignOut={() => void signOut()}
        />
      ) : pending ? (
        <Pane pad={20} gap={16}>
          <DeviceCodeFlow
            message={t("sign_in.pending.instructions")}
            code={pending.userCode}
            verificationUrl={pending.verificationUri}
            verificationLabel={t("sign_in.pending.open_verification")}
            expiresAt={Date.parse(pending.expiresAt)}
            pollIntervalMs={interval * 1000}
            onPoll={poll}
            onSettled={settle}
            footnote={
              <Stack gap={6}>
                <Hint>{t("sign_in.pending.waiting")}</Hint>
                {pending.adminConsentUrl && (
                  <Hint>
                    {t("sign_in.pending.consent_hint")}{" "}
                    <TextLink href={pending.adminConsentUrl} external>
                      {t("sign_in.pending.consent_link")}
                    </TextLink>
                  </Hint>
                )}
              </Stack>
            }
          />
        </Pane>
      ) : (
        <Pane pad={20} gap={16}>
          <Stack gap={16}>
            {ending ? (
              <Stack gap={6}>
                <Status tone={ending.state === "expired" ? "warn" : "rest"}>
                  {t(
                    ending.state === "expired"
                      ? "sign_in.expired.headline"
                      : "sign_in.declined.headline",
                  )}
                </Status>
                <Prose>
                  {t(
                    ending.state === "expired"
                      ? "sign_in.expired.body"
                      : "sign_in.declined.body",
                  )}
                </Prose>
                {ending.reason && (
                  <Hint>
                    {t("sign_in.technical_reason")} {ending.reason}
                  </Hint>
                )}
              </Stack>
            ) : (
              <Prose>{t("sign_in.signed_out.body")}</Prose>
            )}
            <div>
              <Button
                variant="primary"
                loading={busy}
                onClick={() => void start()}
              >
                {t("sign_in.start")}
              </Button>
            </div>
          </Stack>
        </Pane>
      )}
      {error && <ErrorBlock what={error} />}
    </section>
  );
}
