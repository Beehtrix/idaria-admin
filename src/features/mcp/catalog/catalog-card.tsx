"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Button, Hint, Row, Stack, Status } from "@/components/ui";
import { useResource } from "@/lib/use-resource";

import {
  type CatalogEntry,
  searchMcpCatalog,
  verifyCatalogEntry,
} from "./catalog-api";
import { CatalogOrigin } from "./service-step";

type Props = {
  /** The builder's `suggestedQuery` for the missing capability. */
  query: string;
  /** The service is connected already (wizard finished in this chat); the
   *  per-step cards (`fallback`) stay to pick each step's tool. */
  connected?: boolean;
  frozen?: boolean;
  onConnect: (entry: CatalogEntry) => void;
  onOther: () => void;
  onSkip: () => void;
  /** How many draft steps need this service; one card stands for all. */
  steps?: number;
  /** The technical refs, folded away under the card. */
  details?: ReactNode;
  /** Above the fallback when the catalog did not answer (not „no entry“). */
  unavailable?: ReactNode;
  /** Shown when the catalog has no entry, is not set up or does not answer. */
  fallback: ReactNode;
};

/**
 * ADR 0418 — recognition card in the builder chat. The catalog names the hit;
 * nothing is connected until the administrator starts the wizard. Without a hit
 * (or without a catalog) the chat keeps its plain „connect MCP“ path.
 */
export function CatalogMatchCard({
  query,
  connected,
  frozen,
  onConnect,
  onOther,
  onSkip,
  steps,
  details,
  unavailable,
  fallback,
}: Props) {
  const t = useTranslations("mcp");
  const listing = useResource(() => searchMcpCatalog(query), [query]);
  if (listing.loading && !listing.data) return null;
  const entry =
    listing.data?.status === "ok" ? listing.data.entries[0] : undefined;
  if (!entry) {
    // Degraded is not empty: a catalog that did not answer says so.
    const down =
      Boolean(listing.error) || listing.data?.status === "catalog_unavailable";
    return (
      <>
        {down && unavailable}
        {fallback}
      </>
    );
  }
  const unreachable =
    listing.data?.status === "ok" ? listing.data.unavailableSources : [];
  const sources = unreachable.length > 0 && (
    <Hint>
      {t("catalog.sources_unavailable", { sources: unreachable.join(", ") })}
    </Hint>
  );
  if (connected) {
    // Each step still picks its tool on the connected server.
    return (
      <Stack gap={6}>
        <Status tone="ok">
          {t("catalog.card_connected", { name: entry.name })}
        </Status>
        {fallback}
      </Stack>
    );
  }
  return (
    <>
      {sources}
      <MatchBody
        entry={entry}
        query={query}
        steps={steps}
        details={details}
        frozen={frozen}
        onConnect={onConnect}
        onOther={onOther}
        onSkip={onSkip}
      />
    </>
  );
}

function MatchBody({
  entry,
  query,
  frozen,
  onConnect,
  onOther,
  onSkip,
  steps,
  details,
}: Omit<Props, "fallback" | "connected" | "unavailable"> & {
  entry: CatalogEntry;
}) {
  const t = useTranslations("mcp");
  // „im Katalog geprüft“ only after the kernel read the server's metadata.
  const verify = useResource(
    () => verifyCatalogEntry(entry.catalogId),
    [entry.catalogId],
  );
  const official = entry.origin === "catalog" && entry.vendorVerified;
  const writing = entry.tools.write.length;
  return (
    <Stack
      gap={8}
      className="rounded-panel border border-line bg-surface px-16 py-14"
    >
      <Row gap={12} justify="between">
        <span className="text-14 font-medium text-ink">
          {t(official ? "catalog.card_title" : "catalog.card_title_source", {
            name: entry.name,
          })}
        </span>
        {verify.data ? (
          <CatalogOrigin entry={entry} verdict={verify.data.verdict} />
        ) : verify.loading ? (
          <Hint>{t("catalog.checking")}</Hint>
        ) : (
          <CatalogOrigin entry={entry} verdict="unavailable" />
        )}
      </Row>
      <span className="font-mono text-12 text-meta">{entry.endpoint}</span>
      <span className="text-13 text-text">
        {t("catalog.card_meta", {
          auth:
            entry.auth.kind === "oauth"
              ? t("catalog.auth_oauth", { vendor: entry.vendor ?? entry.name })
              : t("catalog.auth_none"),
          tools: entry.tools.read.length + writing,
          writing,
        })}
      </span>
      {steps !== undefined && steps > 0 && (
        <span className="text-13 text-text">
          {t("catalog.card_steps", { count: steps, name: entry.name })}
        </span>
      )}
      <Hint>{t("catalog.card_found", { query })}</Hint>
      <Row gap={8}>
        <Button
          size={32}
          variant="primary"
          disabled={frozen}
          onClick={() => onConnect(entry)}
        >
          {t("catalog.card_connect", { name: entry.name })}
        </Button>
        <Button size={32} disabled={frozen} onClick={onOther}>
          {t("catalog.card_other")}
        </Button>
        <Button size={32} variant="ghost" disabled={frozen} onClick={onSkip}>
          {t("catalog.card_skip", { name: entry.name })}
        </Button>
      </Row>
      {details}
    </Stack>
  );
}
