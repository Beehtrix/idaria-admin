"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";

import { Button, Hint, InlineNotice, Skeleton, Stack } from "@/components/ui";
import {
  getMcpAuthStatus,
  setMcpServerSignInMode,
} from "@/lib/core/agent-builder";
import { useResource } from "@/lib/use-resource";

import { ServerAuth, ServerSignInMode } from "../server-auth";
import { ServiceSignInModeConfirm } from "../service-sign-in-mode-confirm";
import type { CatalogEntry, CatalogServer } from "./catalog-api";

/**
 * Step „Anmelden“: who signs in, and what follows from it. The catalog
 * recommends one shared sign-in; switching to it still goes through the
 * ADR 0208 confirmation.
 */
export function AuthStep({
  server,
  entry,
  onReady,
}: {
  server: CatalogServer;
  entry: CatalogEntry;
  /** Ready to go on, with the line the step bar shows once it is done. */
  onReady: (ready: boolean, summary?: string) => void;
}) {
  const t = useTranslations("mcp");
  const auth = useResource(() => getMcpAuthStatus(server.id), [server.id]);
  const status = auth.data;
  const signInMode = status?.signInMode ?? server.signInMode;
  // An OAuth entry is signed in only when connected: a server that seems
  // unprotected now has not shown that it is the vendor's protected one.
  const ready = Boolean(
    status &&
    (status.connected || (entry.auth.kind !== "oauth" && !status.protected)),
  );
  const who = status?.sharedAuthorizationStoredBy?.email;
  const summary = ready
    ? [
        who ? t("catalog.meta_auth_as", { who }) : t("catalog.meta_auth"),
        signInMode === "service" ? t("catalog.meta_auth_shared") : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;
  useEffect(() => onReady(ready, summary), [onReady, ready, summary]);

  if (auth.loading && !status) return <Skeleton height={160} />;
  const recommendShared =
    entry.recommendedSignInMode === "service" && signInMode !== "service";
  return (
    <Stack gap={16}>
      <span className="max-w-[72ch] text-14 text-text">
        {t("catalog.auth_intro", { name: entry.name })}
      </span>
      {recommendShared && (
        <InlineNotice
          tone="info"
          title={t("catalog.recommend_title")}
          actions={
            <ServiceSignInModeConfirm
              serverName={server.name}
              onConfirm={async () => {
                await setMcpServerSignInMode(server.id, "service", {
                  confirm: true,
                });
                await auth.reload();
              }}
              trigger={({ start, busy }) => (
                <Button
                  size={32}
                  variant="primary"
                  loading={busy}
                  onClick={start}
                >
                  {t("catalog.recommend_action")}
                </Button>
              )}
            />
          }
        >
          {t("catalog.recommend_body", { name: entry.name })}
        </InlineNotice>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-28 max-md:grid-cols-1">
        <Stack gap={8}>
          {signInMode && (
            <ServerSignInMode
              server={server}
              signInMode={signInMode}
              identityResolved={status?.identityResolved}
              onChanged={async () => {
                await auth.reload();
              }}
              explain={
                signInMode === "service"
                  ? t("catalog.sign_in_mode_service_explained")
                  : t("catalog.sign_in_mode_per_user_explained", {
                      name: entry.name,
                    })
              }
            />
          )}
        </Stack>
        <Stack gap={8}>
          <ServerAuth
            server={server}
            auth={auth}
            hideAcquisition
            onConnected={() => void auth.reload()}
          />
          {status &&
            !status.connected &&
            (status.protected || entry.auth.kind === "oauth") && (
              <Hint>{t("catalog.auth_pending")}</Hint>
            )}
        </Stack>
      </div>
    </Stack>
  );
}
