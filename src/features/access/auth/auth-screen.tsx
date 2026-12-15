"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  Code,
  EmptyState,
  ErrorBlock,
  Hint,
  InlineNotice,
  Page,
  PageHeader,
  Pane,
  Status,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  Th,
  Tr,
} from "@/components/ui";
import { TeamsSignInSection } from "@/features/agents/teams/teams-sign-in-section";
import { ConnectTeamsCard } from "@/features/shared/connect-teams-card";
import { useHasCapability } from "@/lib/admin-capabilities-context";
import {
  type AdminAuthProvider,
  ApiError,
  disableAdminAuthProvider,
  enableAdminAuthProvider,
  getAdminAuthProviders,
} from "@/lib/core/api";
import { useHashScroll } from "@/lib/use-hash-scroll";
import { useResource } from "@/lib/use-resource";

import { AUTH_PATH } from "../paths";
import { useSelf } from "../use-self";

// A kernel that reports methods without their settings adds these to the row.
type ProviderRow = AdminAuthProvider & { missing_settings?: string[] };

type Failure = { key: string; status?: number } | { error: unknown };

function failureOf(error: unknown, wasActive: boolean): Failure {
  if (!(error instanceof ApiError)) return { error };
  if (error.body.includes("self_lockout")) return { key: "self_lockout" };
  if (error.body.includes("last_active_provider")) {
    return { key: "last_active" };
  }
  if (error.body.includes("not_in_whitelist")) return { key: "not_allowed" };
  if (error.body.includes("not_configured")) return { key: "not_configured" };
  return {
    key: wasActive ? "disable_failed" : "enable_failed",
    status: error.status,
  };
}

function FailureView({ failure }: { failure: Failure }) {
  const t = useTranslations("auth_methods");
  if ("error" in failure) return <ErrorBlock error={failure.error} />;
  return (
    <InlineNotice
      tone="down"
      title={t.rich(`error.${failure.key}`, {
        status: failure.status ?? 0,
        var: (chunks) => <Code color="text">{chunks}</Code>,
      })}
    />
  );
}

export function AuthScreen() {
  const t = useTranslations("auth_methods");
  const providers = useResource(getAdminAuthProviders);
  const { provider: ownProvider } = useSelf();
  // ADR 0398 — the tenant Teams sign-in needs the Microsoft 365 connector.
  // Gated on the connector, not `teamsSignIn`: an old connector without the
  // delegated sign-in still gets its upgrade hint in this section. Without
  // the connector, ADR 0412's card points to the plugins instead.
  const teamsSignIn = useHasCapability("teamsProvisioner");
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);

  const list: ProviderRow[] | undefined = providers.data?.providers;
  const activeCount = list?.filter((p) => p.active).length ?? 0;
  useHashScroll(list !== undefined);

  const toggle = async (provider: ProviderRow) => {
    setPending(provider.id);
    setFailure(null);
    const change = provider.active
      ? disableAdminAuthProvider(provider.id)
      : enableAdminAuthProvider(provider.id);
    await change
      .then(() => providers.reload())
      .catch((error: unknown) => setFailure(failureOf(error, provider.active)));
    setPending(null);
  };

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        breadcrumbs={[
          { label: t("page.section") },
          { label: t("page.title"), href: AUTH_PATH },
        ]}
        description={t.rich("page.description", {
          var: (chunks) => <Code color="text">{chunks}</Code>,
        })}
      />
      {failure && <FailureView failure={failure} />}
      {providers.error != null && !list ? (
        <ErrorBlock
          title={t("error.list")}
          error={providers.error}
          onRetry={() => void providers.reload()}
        />
      ) : list?.length === 0 ? (
        <EmptyState message={t("empty.message")} />
      ) : (
        <Pane flush>
          <TableScroll>
            <Table rowHeight={52}>
              <thead>
                <tr>
                  <Th>{t("table.method")}</Th>
                  <Th className="w-200">{t("table.kind")}</Th>
                  <Th className="w-120">{t("table.status")}</Th>
                  <Th className="w-200" />
                </tr>
              </thead>
              <tbody>
                {!list && <TableSkeletonRows rows={2} columns={4} />}
                {list?.map((provider) => {
                  const own = provider.id === ownProvider;
                  const last = provider.active && activeCount === 1;
                  const locked = provider.active && (own || last);
                  const unconfigured = provider.configured === false;
                  const missing = provider.missing_settings ?? [];
                  return (
                    <Tr key={provider.id}>
                      <Td strong>
                        {provider.display_name}
                        <br />
                        <Code size={12} color="meta">
                          {provider.id}
                        </Code>
                      </Td>
                      <Td>
                        {t.has(`kind.${provider.kind}`)
                          ? t(`kind.${provider.kind}`)
                          : provider.kind}
                      </Td>
                      <Td>
                        <Status tone={provider.active ? "ok" : "rest"}>
                          {unconfigured
                            ? t("status.not_configured")
                            : provider.active
                              ? t("status.active")
                              : t("status.inactive")}
                        </Status>
                      </Td>
                      <Td>
                        {unconfigured ? (
                          <Hint>
                            {missing.length > 0
                              ? t.rich("hint.missing_settings", {
                                  settings: missing.join(", "),
                                  var: (chunks) => (
                                    <Code size={12} color="meta">
                                      {chunks}
                                    </Code>
                                  ),
                                })
                              : t("hint.not_configured")}
                          </Hint>
                        ) : locked ? (
                          <Hint>{own ? t("hint.own") : t("hint.last")}</Hint>
                        ) : (
                          <Button
                            size={32}
                            loading={pending === provider.id}
                            onClick={() => void toggle(provider)}
                          >
                            {provider.active
                              ? t("button.disable")
                              : t("button.enable")}
                          </Button>
                        )}
                      </Td>
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </TableScroll>
        </Pane>
      )}
      {teamsSignIn ? <TeamsSignInSection /> : <ConnectTeamsCard />}
    </Page>
  );
}
