"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";

import { signalDesktopUiReady } from "@/components/shell/desktop-shell";
import {
  Button,
  Code,
  ErrorBlock,
  Field,
  Icon,
  InlineNotice,
  Pre,
  Skeleton,
  TextInput,
  useNow,
} from "@/components/ui";
import {
  ApiError,
  type AuthProvidersResponse,
  type AuthProviderSummary,
  getAuthProviders,
  getSessionStatus,
  postAuthLogin,
  type SessionStatus,
} from "@/lib/core/api";
import type { SignInFailure } from "@/lib/navigation-failure";

import { EntryFrame, EntryHeading } from "./entry-frame";

const DOCS_URL = "https://github.com/byte5ai/idaria/tree/main/docs";
const LIMIT_CODES: ReadonlySet<string> = new Set([
  "auth.rate_limited",
  "auth.busy",
]);

type View =
  | { kind: "loading" }
  | { kind: "ready"; providers: AuthProviderSummary[] }
  | { kind: "no_providers" }
  | { kind: "failed"; error: unknown };

type Limit = { until: number; busy: boolean };

/** Seconds the rate limiter asks for, or `null` for any other error. */
function retryAfterSeconds(error: unknown) {
  if (
    !(error instanceof ApiError) ||
    error.code === null ||
    !LIMIT_CODES.has(error.code)
  ) {
    return null;
  }
  const body = (() => {
    try {
      return JSON.parse(error.body) as { retry_after_s?: unknown };
    } catch {
      return null;
    }
  })();
  const seconds = body?.retry_after_s;
  return typeof seconds === "number" &&
    Number.isInteger(seconds) &&
    seconds >= 1
    ? seconds
    : 1;
}

function useLimit() {
  const [limit, setLimit] = useState<Limit | null>(null);
  const now = useNow(1000, limit !== null);
  const seconds =
    limit !== null && now !== null
      ? Math.ceil((limit.until - now) / 1000)
      : null;
  return {
    busy: limit?.busy ?? false,
    seconds: seconds !== null && seconds > 0 ? seconds : null,
    waiting: limit !== null && (seconds === null || seconds > 0),
    setLimit,
  };
}

function WaitNotice({ seconds, busy }: { seconds: number; busy: boolean }) {
  const t = useTranslations("login");
  return (
    <InlineNotice
      tone="warn"
      title={busy ? t("limit.busy_title") : t("limit.title")}
    >
      {t("limit.body", { seconds })}
    </InlineNotice>
  );
}

function PasswordForm({
  providerId,
  returnPath,
}: {
  providerId: string;
  returnPath: string;
}) {
  const t = useTranslations("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // The error, not its text: the notice follows a language switch.
  const [failure, setFailure] = useState<{ error: unknown } | null>(null);
  const { busy, seconds, waiting, setLimit } = useLimit();

  const describe = (error: unknown): ReactNode => {
    if (error instanceof ApiError && error.status === 401) {
      return (
        <InlineNotice tone="down" title={t("error.title")}>
          {error.code === "auth.user_disabled"
            ? t("error.user_disabled")
            : t("error.invalid_credentials")}
        </InlineNotice>
      );
    }
    if (error instanceof ApiError && error.code === "auth.not_whitelisted") {
      return (
        <InlineNotice tone="down" title={t("error.title")}>
          {t("error.not_whitelisted")}
        </InlineNotice>
      );
    }
    return <ErrorBlock error={error} />;
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailure(null);
    setSubmitting(true);
    await postAuthLogin(providerId, { email, password })
      .then((result) => {
        // The server set the cookie; a full load starts the shell fresh.
        window.location.href = returnPath;
        return result;
      })
      .catch((error: unknown) => {
        const wait = retryAfterSeconds(error);
        if (wait === null) {
          setFailure({ error });
        } else {
          setLimit({
            until: Date.now() + wait * 1000,
            busy: error instanceof ApiError && error.code === "auth.busy",
          });
        }
        setSubmitting(false);
      });
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="contents">
      <Field label={t("label.email")}>
        <TextInput
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      <Field label={t("label.password")}>
        <TextInput
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      {seconds !== null && <WaitNotice seconds={seconds} busy={busy} />}
      {failure && describe(failure.error)}
      <Button
        type="submit"
        variant="primary"
        loading={submitting}
        disabled={waiting}
      >
        {t("button.submit")}
      </Button>
    </form>
  );
}

function Providers({
  providers,
  returnPath,
}: {
  providers: AuthProviderSummary[];
  returnPath: string;
}) {
  const t = useTranslations("login");
  const password = providers.find((provider) => provider.kind === "password");
  const oidc = providers.filter((provider) => provider.kind === "oidc");
  return (
    <>
      {oidc.map((provider) => (
        // A full page load: the middleware redirects on to the provider.
        <a
          key={provider.id}
          href={`/bot-api/v1/auth/login/${encodeURIComponent(provider.id)}/start?return=${encodeURIComponent(returnPath)}`}
          className="inline-flex h-40 items-center justify-center gap-8 rounded-control border border-line-strong bg-lit px-16 py-0 text-14 font-medium whitespace-nowrap text-ink no-underline transition-colors duration-150 ease-light hover:border-ink"
        >
          {t("button.continue_with", { provider: provider.displayName })}
          <Icon name="arrow-right" size={14} />
        </a>
      ))}
      {oidc.length > 0 && password && (
        <div className="flex items-center gap-12">
          <div className="h-1 flex-1 bg-line" />
          <span className="text-13 text-meta">{t("label.or_email")}</span>
          <div className="h-1 flex-1 bg-line" />
        </div>
      )}
      {password && (
        <PasswordForm providerId={password.id} returnPath={returnPath} />
      )}
    </>
  );
}

/** Message key per sign-in error code from a failed callback redirect. */
const CALLBACK_MESSAGE: Readonly<Record<string, string>> = {
  "auth.not_whitelisted": "error.not_whitelisted",
  "auth.user_disabled": "error.user_disabled",
  "auth.state_mismatch": "error.expired",
  "auth.state_missing": "error.expired",
  "auth.callback_invalid": "error.expired",
  "auth.idp_error": "error.idp_error",
};

/** A provider sign-in came back failed (see `lib/navigation-failure.ts`). */
function CallbackFailure({
  failure,
  providers,
}: {
  failure: SignInFailure;
  providers: AuthProviderSummary[];
}) {
  const t = useTranslations("login");
  const provider =
    providers.find((entry) => entry.id === failure.provider)?.displayName ??
    failure.provider ??
    t("error.provider_unknown");
  const rich = {
    provider,
    email: failure.email ?? "",
    code: failure.code,
    var: (chunks: ReactNode) => <Code>{chunks}</Code>,
  };
  const key =
    failure.code === "auth.unknown_user"
      ? failure.email
        ? "error.unknown_user_email"
        : "error.unknown_user"
      : (CALLBACK_MESSAGE[failure.code] ?? "error.callback_failed");
  return (
    <InlineNotice tone="down" title={t("error.title")}>
      <span className="flex flex-col gap-10">
        <span>{t.rich(key, rich)}</span>
        {failure.message && (
          <details>
            <summary className="cursor-pointer text-13 text-meta">
              {t("error.details")}
            </summary>
            <span className="mt-8 block">
              <Pre className="break-words whitespace-pre-wrap">
                {`${failure.code}: ${failure.message}`}
              </Pre>
            </span>
          </details>
        )}
      </span>
    </InlineNotice>
  );
}

export function LoginScreen({
  returnPath,
  forceForm,
  setupDone,
  callbackError,
  instance,
}: {
  returnPath: string;
  /** Asked for a new login: show the form even with a live session. */
  forceForm: boolean;
  /** Came from `/setup`, which is already done. */
  setupDone: boolean;
  /** Error code of a provider sign-in that failed on its way back. */
  callbackError: SignInFailure | null;
  instance: string | null;
}) {
  const t = useTranslations("login");
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [notAdmin, setNotAdmin] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (view.kind !== "loading") signalDesktopUiReady();
  }, [view.kind]);

  useEffect(() => {
    let cancelled = false;

    const decide = (
      session: SessionStatus | null,
      auth: AuthProvidersResponse,
    ) => {
      if (session?.authenticated && !forceForm) {
        router.replace(returnPath);
        return;
      }
      if (auth.setup_required) {
        router.replace(`/setup?return=${encodeURIComponent(returnPath)}`);
        return;
      }
      setView(
        auth.providers.length === 0
          ? { kind: "no_providers" }
          : { kind: "ready", providers: auth.providers },
      );
    };

    const load = async () => {
      const [session, providers] = await Promise.all([
        getSessionStatus().catch((error: unknown) => {
          // Signed in with the provider, but no admin: say so at the form.
          if (
            !cancelled &&
            error instanceof ApiError &&
            error.code === "auth.not_whitelisted"
          ) {
            setNotAdmin(true);
          }
          return null;
        }),
        getAuthProviders()
          .then((auth) => auth)
          .catch((error: unknown) => {
            if (!cancelled) setView({ kind: "failed", error });
            return null;
          }),
      ]);
      if (!cancelled && providers) decide(session, providers);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [returnPath, router, forceForm, attempt]);

  return (
    <EntryFrame
      footer={
        <>
          <span>{t("footer.session_hint")}</span>
          <a
            href={DOCS_URL}
            target="_blank"
            rel="noreferrer"
            className="text-meta underline"
          >
            {t("footer.help")}
          </a>
        </>
      }
    >
      <EntryHeading title={t("title")}>
        {instance ? t("subtitle_instance", { instance }) : t("subtitle")}
      </EntryHeading>
      {setupDone && (
        <InlineNotice tone="info" title={t("setup_done.title")}>
          {t("setup_done.body")}
        </InlineNotice>
      )}
      {callbackError && !notAdmin && (
        <CallbackFailure
          failure={callbackError}
          providers={view.kind === "ready" ? view.providers : []}
        />
      )}
      {notAdmin && (
        <InlineNotice tone="down" title={t("error.title")}>
          {t("error.not_whitelisted")}
        </InlineNotice>
      )}
      {view.kind === "loading" && (
        <div
          role="status"
          aria-label={t("loading")}
          className="flex flex-col gap-24"
        >
          <Skeleton height={42} className="rounded-control" />
          <Skeleton height={42} className="rounded-control" />
          <Skeleton height={40} className="rounded-control" />
        </div>
      )}
      {view.kind === "failed" && (
        <ErrorBlock
          error={view.error}
          what={t("error.providers_unavailable")}
          onRetry={() => {
            setView({ kind: "loading" });
            setAttempt((count) => count + 1);
          }}
        />
      )}
      {view.kind === "no_providers" && (
        <InlineNotice tone="warn" title={t("no_providers.title")}>
          {t.rich("no_providers.body", {
            code: (chunks) => <Code>{chunks}</Code>,
          })}
        </InlineNotice>
      )}
      {view.kind === "ready" && (
        <Providers providers={view.providers} returnPath={returnPath} />
      )}
    </EntryFrame>
  );
}
