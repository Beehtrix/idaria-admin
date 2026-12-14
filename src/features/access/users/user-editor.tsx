"use client";

import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  Divider,
  ErrorBlock,
  Fact,
  FactGrid,
  Field,
  Hint,
  Row,
  Stack,
  Status,
  Switch,
  TextInput,
  TextLink,
} from "@/components/ui";
import {
  type AdminUser,
  ApiError,
  deleteAdminUser,
  getAdminUser,
  resetAdminUserPassword,
  updateAdminUser,
} from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { shortDateTime } from "../../shared/date-text";
import {
  belowPolicySince,
  passwordHintText,
  passwordLengthText,
  type PasswordPolicy,
  passwordReasonText,
  passwordRejectionOf,
} from "../../shared/password-policy";
import { USERS_PATH } from "../paths";
import { providerLabel } from "./user-text";

function ProfileForm({
  user,
  self,
  onSaved,
}: {
  user: AdminUser;
  self: boolean;
  onSaved: (user: AdminUser) => void;
}) {
  const t = useTranslations("users");
  const [displayName, setDisplayName] = useState(user.display_name);
  const [active, setActive] = useState(user.status === "active");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const [lockout, setLockout] = useState(false);

  const save = async () => {
    setBusy(true);
    setSaved(false);
    setLockout(false);
    setError(undefined);
    await updateAdminUser(user.id, {
      display_name: displayName,
      status: active ? "active" : "disabled",
    })
      .then((result) => {
        setSaved(true);
        onSaved(result.user);
        return result;
      })
      .catch((cause: unknown) => {
        if (
          cause instanceof ApiError &&
          cause.body.includes("admin_users.self_lockout")
        ) {
          setActive(true);
          setLockout(true);
          return;
        }
        setError(cause);
      });
    setBusy(false);
  };

  return (
    <>
      <Field label={t("field.display_name")}>
        <TextInput
          value={displayName}
          placeholder={user.email}
          onChange={(event) => {
            setSaved(false);
            setDisplayName(event.target.value);
          }}
        />
      </Field>
      <Switch
        checked={active}
        disabled={self}
        label={t("field.active")}
        description={self ? t("self.no_disable") : t("field.active_hint")}
        onChange={(value) => {
          setSaved(false);
          setActive(value);
        }}
      />
      <Row gap={12}>
        <Button
          size={32}
          variant="primary"
          loading={busy}
          onClick={() => void save()}
        >
          {t("button.save")}
        </Button>
        {saved && <Status tone="ok">{t("saved.profile")}</Status>}
        {lockout && <Status tone="down">{t("self.no_disable")}</Status>}
      </Row>
      {error != null && <ErrorBlock error={error} />}
    </>
  );
}

/** The mark for a password set before the current policy, with its date. */
function BelowPolicyNotice({ since }: { since: string }) {
  const t = useTranslations("users");
  const format = useFormatter();
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Status tone="warn">{t("below_policy.label")}</Status>
      <Hint>
        {t("below_policy.text", { date: shortDateTime(since, format) })}
      </Hint>
    </div>
  );
}

function PasswordForm({
  user,
  policy,
  onReset,
}: {
  user: AdminUser;
  policy: PasswordPolicy | undefined;
  onReset: (user: AdminUser) => void;
}) {
  const t = useTranslations("users");
  const tGlobal = useTranslations("global");
  const [password, setPassword] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const since = belowPolicySince(user);
  const lengthHint = passwordHintText(policy, tGlobal);
  // The account as it is when the reset comes back, not as it was when the
  // reset started: a profile save may land in between.
  const current = useRef(user);
  useEffect(() => {
    current.current = user;
  }, [user]);

  const reset = async () => {
    setDone(false);
    setError(undefined);
    const problem = password
      ? passwordLengthText(password, policy, tGlobal)
      : t("validation.password_required");
    setInvalid(problem);
    if (problem) return;
    setBusy(true);
    await resetAdminUserPassword(user.id, password)
      .then(() => {
        setDone(true);
        setPassword("");
        // The kernel clears the mark with the reset.
        if (since) {
          onReset({ ...current.current, password_below_policy_since: null });
        }
        return undefined;
      })
      .catch((cause: unknown) => {
        if (
          cause instanceof ApiError &&
          cause.code === "admin_users.not_local"
        ) {
          setInvalid(t("validation.not_local"));
          return;
        }
        const rejection = passwordRejectionOf(cause, policy);
        if (rejection) {
          setInvalid(
            passwordReasonText(rejection.reason, rejection.limits, tGlobal),
          );
          return;
        }
        setError(cause);
      });
    setBusy(false);
  };

  return (
    <>
      {since && <BelowPolicyNotice since={since} />}
      <Field
        label={t("field.new_password")}
        hint={
          lengthHint
            ? `${lengthHint} ${t("field.new_password_hint")}`
            : t("field.new_password_hint")
        }
        error={invalid ?? undefined}
      >
        <TextInput
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>
      <Button size={32} loading={busy} onClick={() => void reset()}>
        {t("button.reset_password")}
      </Button>
      {done && <Status tone="ok">{t("saved.password")}</Status>}
      {error != null && <ErrorBlock error={error} />}
    </>
  );
}

/** `null` = the server could not count them (or the count is still loading). */
function deleteConfirmText(
  routineCount: number | null,
  t: ReturnType<typeof useTranslations>,
): string {
  if (routineCount === null) return t("delete.confirm_text_routines_unknown");
  if (routineCount > 0)
    return t("delete.confirm_text_routines", { count: routineCount });
  return t("delete.confirm_text");
}

function DeleteRow({
  user,
  self,
  routineCount,
  onDeleted,
}: {
  user: AdminUser;
  self: boolean;
  routineCount: number | null;
  onDeleted: () => void;
}) {
  const t = useTranslations("users");
  return (
    <div className="flex min-w-0 items-center justify-between gap-12">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-14 font-medium text-ink">
          {t("delete.title")}
        </span>
        <Hint>{self ? t("self.no_delete") : t("delete.text")}</Hint>
      </div>
      <ConfirmAction
        level={2}
        tone="down"
        title={t("delete.confirm_title", { email: user.email })}
        confirmLabel={t("button.delete_confirm")}
        acknowledgeLabel={t("delete.acknowledge")}
        onConfirm={() => deleteAdminUser(user.id).then(onDeleted)}
        trigger={({ start, busy }) => (
          <Button
            size={32}
            variant="danger"
            disabled={self}
            loading={busy}
            onClick={start}
          >
            {t("button.delete")}
          </Button>
        )}
      >
        <Stack gap={8}>
          <span className="text-14 leading-[1.5] text-text">
            {deleteConfirmText(routineCount, t)}
          </span>
          <span className="text-14 leading-[1.5] text-text">
            {t("delete.memory_remains")}{" "}
            <TextLink href="/system/storage#memory-purge">
              {t("delete.open_purge")}
            </TextLink>
          </span>
        </Stack>
      </ConfirmAction>
    </div>
  );
}

export type UserEditorProps = {
  user: AdminUser;
  /** `undefined` while loading or unavailable: the kernel still checks. */
  passwordPolicy: PasswordPolicy | undefined;
  self: boolean;
  /** The only active account left: it is the one signed in. */
  lastActive: boolean;
  onSaved: (user: AdminUser) => void;
  onDeleted?: () => void;
};

export function UserEditor({
  user,
  passwordPolicy,
  self,
  lastActive,
  onSaved,
  onDeleted,
}: UserEditorProps) {
  const t = useTranslations("users");
  const router = useRouter();
  const local = user.provider === "local";
  // Only the detail response carries the routine count and the knowledge-graph id.
  const detail = useResource(() => getAdminUser(user.id), [user.id]);
  const idariaUserId = detail.data?.user.idariaUserId;
  const routineCount = detail.data ? (detail.data.routine_count ?? null) : null;
  return (
    <Stack>
      <FactGrid columns={3}>
        <Fact label={t("field.email")}>{user.email}</Fact>
        <Fact label={t("table.provider")}>
          {providerLabel(user.provider, t)}
        </Fact>
        <Fact label={t("field.id")}>
          <Code>{user.id}</Code>
        </Fact>
      </FactGrid>
      <Hint>
        {idariaUserId ? (
          <>
            {t("field.idaria_user_id")} <Code>{idariaUserId}</Code>
            {" — "}
            {t("field.idaria_user_id_hint")}
          </>
        ) : detail.data ? (
          t("field.idaria_user_id_none")
        ) : null}
      </Hint>
      {self && lastActive && <Hint>{t("self.last_admin")}</Hint>}
      <ProfileForm user={user} self={self} onSaved={onSaved} />
      {local && (
        <>
          <Divider />
          <PasswordForm user={user} policy={passwordPolicy} onReset={onSaved} />
        </>
      )}
      <Divider />
      <DeleteRow
        user={user}
        self={self}
        routineCount={routineCount}
        onDeleted={onDeleted ?? (() => router.replace(USERS_PATH))}
      />
    </Stack>
  );
}
