"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  ErrorBlock,
  Icon,
  Page,
  PageHeader,
  Pane,
  Skeleton,
  Status,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import { useHasCapability } from "@/lib/admin-capabilities-context";
import type { AdminUser } from "@/lib/core/api";
import { useResource } from "@/lib/use-resource";

import { rowProps } from "../../privacy/row-props";
import { listAllAdminUsers } from "../../shared/admin-users";
import { shortDateTime } from "../../shared/date-text";
import { belowPolicySince } from "../../shared/password-policy";
import { useAdminPasswordPolicy } from "../../shared/use-password-policy";
import { USERS_PATH } from "../paths";
import { useSelf } from "../use-self";
import { CreateUserModal } from "./create-user-modal";
import { UserEditor } from "./user-editor";
import { lastLoginText, providerLabel } from "./user-text";
import { WeakPasswordsNotice } from "./weak-passwords-notice";

function UserCell({ user, self }: { user: AdminUser; self: boolean }) {
  const t = useTranslations("users");
  const named = user.display_name && user.display_name !== user.email;
  const sub = [named ? user.email : null, self ? t("table.you") : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <>
      {named ? user.display_name : user.email}
      {sub && (
        <>
          <br />
          <span className="text-13 leading-[1.45] text-meta">{sub}</span>
        </>
      )}
    </>
  );
}

function UserRow({
  user,
  self,
  selected,
  onSelect,
}: {
  user: AdminUser;
  self: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useTranslations("users");
  const format = useFormatter();
  const now = useNow();
  const active = user.status === "active";
  const belowSince = belowPolicySince(user);
  return (
    <Tr selected={selected} muted={!active} {...rowProps(onSelect)}>
      <Td strong>
        <UserCell user={user} self={self} />
      </Td>
      <Td>{providerLabel(user.provider, t)}</Td>
      <Td>
        <Status tone={active ? "ok" : "rest"}>
          {t(`status.${user.status}`)}
        </Status>
        {belowSince && (
          <>
            <br />
            <span
              title={t("below_policy.text", {
                date: shortDateTime(belowSince, format),
              })}
            >
              <Status tone="warn" size={12}>
                {t("below_policy.label")}
              </Status>
            </span>
          </>
        )}
      </Td>
      <Td>
        <Code color="text">
          {lastLoginText(user.last_login_at, now, t, format)}
        </Code>
      </Td>
    </Tr>
  );
}

export function UsersScreen() {
  const t = useTranslations("users");
  // ADR 0398 — Entra accounts appear only where Entra sign-in is active.
  const entraSignIn = useHasCapability("entraSignIn");
  const users = useResource(listAllAdminUsers);
  const { isSelf } = useSelf();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const passwordPolicy = useAdminPasswordPolicy();

  // #67 — every page of the installation, not the kernel's first 100.
  const list = users.data;
  const selected = list?.find((u) => u.id === selectedId) ?? list?.[0];
  const activeCount =
    list?.filter((user) => user.status === "active").length ?? 0;
  const situation =
    list && users.error == null
      ? {
          context: t("situation.count", {
            total: list.length,
            active: activeCount,
          }),
          attention:
            list.length > 0 && list.every((user) => user.role === "admin")
              ? t("situation.all_admin", { count: list.length })
              : undefined,
        }
      : undefined;

  const replaceUser = (next: AdminUser) => {
    users.mutate((current) =>
      (current ?? []).map((user) => (user.id === next.id ? next : user)),
    );
  };

  // The kernel orders by created_at, so the new account belongs at the end.
  // It is shown right away; the reload only confirms it.
  const created = (user: AdminUser) => {
    setCreating(false);
    setSelectedId(user.id);
    users.mutate((current) => [
      ...(current ?? []).filter((entry) => entry.id !== user.id),
      user,
    ]);
    void users.reload();
  };

  const deleted = () => {
    setSelectedId(null);
    void users.reload();
  };

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        situation={situation}
        breadcrumbs={[
          { label: t("page.section") },
          { label: t("page.title"), href: USERS_PATH },
        ]}
        description={t(
          entraSignIn ? "page.description" : "page.description_local_only",
        )}
        actions={
          <Button
            variant="primary"
            icon="plus"
            onClick={() => setCreating(true)}
          >
            {t("button.create")}
          </Button>
        }
      />
      <div
        role="status"
        className="glass-lit flex items-start gap-12 rounded-12 border border-line px-16 py-14 shadow-lit"
      >
        <span className="mt-2 text-text">
          <Icon name="users" size={16} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <span className="text-14 font-medium text-ink">
            {t("role.title")}
          </span>
          <span className="text-14 leading-[1.5] text-text">
            {t("role.text")}
          </span>
        </div>
      </div>
      {passwordPolicy?.mode === "relaxed" && (
        <WeakPasswordsNotice policy={passwordPolicy} />
      )}
      {users.error != null && !list ? (
        <ErrorBlock
          title={t("error.list")}
          error={users.error}
          onRetry={() => void users.reload()}
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-20 xl:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)]">
          <Pane flush>
            <TableScroll>
              <Table rowHeight={52}>
                <thead>
                  <tr>
                    <Th>{t("table.user")}</Th>
                    <Th>{t("table.provider")}</Th>
                    <Th>{t("table.status")}</Th>
                    <Th>{t("table.last_login")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {!list && <TableSkeletonRows rows={4} columns={4} />}
                  {list?.map((user) => (
                    <UserRow
                      key={user.id}
                      user={user}
                      self={isSelf(user)}
                      selected={user.id === selected?.id}
                      onSelect={() => setSelectedId(user.id)}
                    />
                  ))}
                </tbody>
              </Table>
            </TableScroll>
          </Pane>
          {!list && <Skeleton height={420} />}
          {selected && (
            <Pane pad={16} gap={12} title={selected.email}>
              <UserEditor
                key={selected.id}
                user={selected}
                passwordPolicy={passwordPolicy}
                self={isSelf(selected)}
                lastActive={activeCount === 1}
                onSaved={replaceUser}
                onDeleted={deleted}
              />
            </Pane>
          )}
        </div>
      )}
      {creating && (
        <CreateUserModal
          passwordPolicy={passwordPolicy}
          onClose={() => setCreating(false)}
          onCreated={created}
        />
      )}
    </Page>
  );
}
