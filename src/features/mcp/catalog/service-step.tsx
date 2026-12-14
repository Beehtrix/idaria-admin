"use client";

import { useTranslations } from "next-intl";

import {
  Button,
  Fact,
  FactGrid,
  Hint,
  InlineNotice,
  Skeleton,
  Stack,
  Status,
} from "@/components/ui";
import type { Resource } from "@/lib/use-resource";

import { McpError } from "../mcp-error";
import {
  type CatalogEntry,
  type CatalogVerification,
  isCatalogVerified,
  type VerifiedEntry,
} from "./catalog-api";

/** Origin line of an entry: vouched catalog with vendor, or a plain source. */
export function CatalogOrigin({
  entry,
  verdict,
}: {
  entry: CatalogEntry;
  verdict: CatalogVerification["verdict"] | undefined;
}) {
  const t = useTranslations("mcp");
  if (isCatalogVerified(entry, verdict)) {
    return <Status tone="ok">{t("catalog.verified")}</Status>;
  }
  if (entry.origin === "plugin_source") {
    return <Status tone="warn">{t("catalog.not_from_vendor")}</Status>;
  }
  return (
    <Status tone="down">
      {t(`catalog.verdict_${verdict ?? "unavailable"}`)}
    </Status>
  );
}

export function ServiceStep({
  verify,
  manualFallback,
  connected,
}: {
  verify: Resource<VerifiedEntry>;
  /** The refusal leaves entering the address by hand (footer button). */
  manualFallback: boolean;
  /** A server for the entry exists already; the wizard goes on with it. */
  connected: boolean;
}) {
  const t = useTranslations("mcp");
  if (verify.loading && !verify.data) return <Skeleton height={160} />;
  if (!verify.data) {
    return (
      <McpError
        error={verify.error}
        {...(manualFallback ? {} : { todo: t("catalog.verify_failed_next") })}
        onRetry={() => void verify.reload()}
      />
    );
  }
  const { entry, verdict, checks } = verify.data;
  const writing = entry.tools.write.length;
  // A failed metadata check is never bypassed by entering the address.
  const refused = !isCatalogVerified(entry, verdict) && !connected;
  return (
    <Stack gap={16}>
      {refused && (
        <InlineNotice
          tone={verdict === "mismatch" ? "down" : "warn"}
          title={t(
            verdict === "mismatch"
              ? "catalog.verify_mismatch_title"
              : "catalog.verify_unavailable_title",
          )}
          actions={
            <Button
              size={32}
              loading={verify.loading}
              onClick={() => void verify.reload()}
            >
              {t("catalog.verify_again")}
            </Button>
          }
        >
          {t(
            verdict === "mismatch"
              ? "catalog.verify_mismatch_body"
              : "catalog.verify_unavailable_body",
          )}
        </InlineNotice>
      )}
      <FactGrid columns={2}>
        <Fact label={t("catalog.address")}>
          <span className="font-mono">{entry.endpoint}</span>
        </Fact>
        <Fact label={t("catalog.origin")}>
          <CatalogOrigin entry={entry} verdict={verdict} />
        </Fact>
        <Fact label={t("catalog.sign_in")}>
          {entry.auth.kind === "oauth"
            ? t("catalog.auth_oauth", { vendor: entry.vendor ?? entry.name })
            : t("catalog.auth_none")}
        </Fact>
        <Fact label={t("catalog.tools")}>
          {t("catalog.tools_value", {
            total: entry.tools.read.length + writing,
            writing,
          })}
        </Fact>
      </FactGrid>
      {entry.description && <Hint>{entry.description}</Hint>}
      <Stack gap={4}>
        {checks.map((check) => (
          <Status key={check.check} tone={check.ok ? "ok" : "down"} size={12}>
            {t.has(`catalog.check.${check.check}`)
              ? t(`catalog.check.${check.check}`)
              : check.check}
          </Status>
        ))}
      </Stack>
      <Hint>{t("catalog.nothing_connected")}</Hint>
    </Stack>
  );
}
