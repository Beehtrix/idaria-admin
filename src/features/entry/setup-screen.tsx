"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";

import { signalDesktopUiReady } from "@/components/shell/desktop-shell";
import {
  Button,
  ErrorBlock,
  Field,
  InlineNotice,
  Skeleton,
  TextInput,
} from "@/components/ui";
import { ApiError, getAuthProviders, postAuthSetup } from "@/lib/core/api";

import {
  passwordHintText,
  passwordLengthProblem,
  type PasswordPolicy,
  passwordReasonText,
  passwordRejectionOf,
  resolvePasswordPolicy,
} from "../shared/password-policy";
import { EntryFrame, EntryHeading } from "./entry-frame";

type View =
  | { kind: "loading" }
  | {
      kind: "ready";
      tokenRequired: boolean;
      /** `undefined`: the kernel sent a policy the UI cannot read. */
      policy: PasswordPolicy | undefined;
    }
  /** Closed, and no account exists: sending the browser to the login would
   *  claim a setup that never happened. */
  | { kind: "closed"; reason: ClosedReason }
  | { kind: "failed"; error: unknown };

type ClosedReason = "disabled_at_boot" | "no_local_provider";

/** What went wrong, not its text: the notice follows a language switch. */
type Failure = { kind: "too_short" } | { kind: "error"; error: unknown };

function SetupForm({
  tokenRequired,
  policy,
  returnPath,
}: {
  tokenRequired: boolean;
  policy: PasswordPolicy | undefined;
  returnPath: string;
}) {
  const t = useTranslations("setup");
  const tGlobal = useTranslations("global");
  const [token, setToken] = useState("");
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  const mismatch = repeat.length > 0 && repeat !== password;
  // Without a readable policy nothing is pre-checked; the kernel refuses with
  // the real limits.
  const lengthProblem = policy ? passwordLengthProblem(password, policy) : null;
  const tooLong = lengthProblem === "too_long";

  const notice = (text: string, actions?: ReactNode) => (
    <InlineNotice tone="down" title={t("error.title")} actions={actions}>
      {text}
    </InlineNotice>
  );

  const describe = (error: unknown): ReactNode => {
    if (!(error instanceof ApiError)) return <ErrorBlock error={error} />;
    if (error.status === 403) return notice(t("error.token_invalid"));
    if (error.status === 409) return notice(t("error.in_progress"));
    if (error.status === 410 && error.code === "auth.setup_disabled") {
      return notice(t("error.disabled"));
    }
    if (error.status === 410 && error.code === "auth.setup_no_local_provider") {
      return notice(t("error.no_local_provider"));
    }
    if (error.status === 410) {
      return notice(
        t("error.locked"),
        <Button size={32} href="/login">
          {t("button.to_login")}
        </Button>,
      );
    }
    if (error.code === "auth.busy") return notice(t("error.busy"));
    const rejection = passwordRejectionOf(error, policy);
    if (rejection) {
      return notice(
        passwordReasonText(rejection.reason, rejection.limits, tGlobal),
      );
    }
    if (error.status === 400) return notice(t("error.rejected"));
    return <ErrorBlock error={error} />;
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (mismatch || tooLong || password !== repeat) return;
    if (policy && lengthProblem === "too_short") {
      setFailure({ kind: "too_short" });
      return;
    }
    setFailure(null);
    setSubmitting(true);
    await postAuthSetup({
      email: email.trim(),
      password,
      ...(displayName.trim() ? { display_name: displayName.trim() } : {}),
      ...(tokenRequired ? { setup_token: token.trim() } : {}),
    })
      .then((result) => {
        // Signed in by the server: the session cookie is set.
        window.location.href = returnPath;
        return result;
      })
      .catch((error: unknown) => {
        setFailure({ kind: "error", error });
        setSubmitting(false);
      });
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="contents">
      {tokenRequired && (
        <Field
          label={t("label.token")}
          required
          hint={t.rich("hint.token", {
            code: (chunks) => <code className="font-mono">{chunks}</code>,
          })}
        >
          <TextInput
            mono
            required
            autoComplete="off"
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
        </Field>
      )}
      <Field label={t("label.email")} required>
        <TextInput
          type="email"
          required
          autoComplete="username"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      <Field label={t("label.display_name")}>
        <TextInput
          autoComplete="name"
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-12">
        <Field
          label={t("label.password")}
          required
          hint={tooLong ? undefined : passwordHintText(policy, tGlobal)}
          error={
            tooLong && policy
              ? passwordReasonText("too_long", policy, tGlobal)
              : undefined
          }
        >
          <TextInput
            type="password"
            required
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
        <Field
          label={t("label.repeat")}
          required
          error={mismatch ? t("error.mismatch") : undefined}
        >
          <TextInput
            type="password"
            required
            autoComplete="new-password"
            value={repeat}
            onChange={(event) => setRepeat(event.target.value)}
          />
        </Field>
      </div>
      {failure?.kind === "too_short" &&
        policy &&
        notice(passwordReasonText("too_short", policy, tGlobal))}
      {failure?.kind === "error" && describe(failure.error)}
      <Button type="submit" variant="primary" loading={submitting}>
        {t("button.submit")}
      </Button>
    </form>
  );
}

/** First admin of an installation. Done once, then it leads to the login. */
export function SetupScreen({ returnPath }: { returnPath: string }) {
  const t = useTranslations("setup");
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (view.kind !== "loading") signalDesktopUiReady();
  }, [view.kind]);

  useEffect(() => {
    let cancelled = false;
    void getAuthProviders()
      .then((auth) => {
        if (cancelled) return auth;
        if (auth.setup_required) {
          setView({
            kind: "ready",
            tokenRequired: auth.setup_token_required,
            policy: resolvePasswordPolicy(auth.password_policy),
          });
        } else if (
          auth.setup_state === "disabled_at_boot" ||
          auth.setup_state === "no_local_provider"
        ) {
          setView({ kind: "closed", reason: auth.setup_state });
        } else {
          // `locked`, or a kernel that does not name the reason yet.
          const query = new URLSearchParams({
            return: returnPath,
            setup: "done",
          });
          router.replace(`/login?${query.toString()}`);
        }
        return auth;
      })
      .catch((error: unknown) => {
        if (!cancelled) setView({ kind: "failed", error });
      });
    return () => {
      cancelled = true;
    };
  }, [returnPath, router, attempt]);

  return (
    <EntryFrame footer={<span>{t("footer.next")}</span>}>
      <EntryHeading eyebrow={t("eyebrow")} title={t("title")}>
        {t("intro")}
      </EntryHeading>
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
          what={t("error.status_unavailable")}
          onRetry={() => {
            setView({ kind: "loading" });
            setAttempt((count) => count + 1);
          }}
        />
      )}
      {view.kind === "closed" && (
        <InlineNotice
          tone="down"
          title={t("closed.title")}
          actions={
            view.reason === "no_local_provider" ? (
              <Button size={32} href="/login">
                {t("button.to_login")}
              </Button>
            ) : (
              <Button
                size={32}
                onClick={() => {
                  setView({ kind: "loading" });
                  setAttempt((count) => count + 1);
                }}
              >
                {t("button.recheck")}
              </Button>
            )
          }
        >
          {view.reason === "no_local_provider"
            ? t("error.no_local_provider")
            : t("error.disabled")}
        </InlineNotice>
      )}
      {view.kind === "ready" && (
        <SetupForm
          tokenRequired={view.tokenRequired}
          policy={view.policy}
          returnPath={returnPath}
        />
      )}
    </EntryFrame>
  );
}
