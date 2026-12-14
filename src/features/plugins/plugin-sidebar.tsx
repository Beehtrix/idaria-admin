"use client";

import { useFormatter, useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import {
  canAcknowledge,
  Code,
  ErrorBlock,
  Fact,
  FactGrid,
  Hint,
  Icon,
  type IconName,
  InlineNotice,
  ScanAcknowledge,
  ScanVerdict,
  SideSection,
  Stack,
  TextLink,
} from "@/components/ui";
import { useAppVersion } from "@/lib/app-version-context";
import type { PrivacyNameDetector } from "@/lib/core/api";
import { getPrivacyPosture } from "@/lib/core/api";
import { UNKNOWN_VERSION } from "@/lib/core/app-version";
import { supportDetail } from "@/lib/core/scan-failure";
import type {
  Plugin,
  PluginPermissionsSummary,
  PluginVerdict,
} from "@/lib/core/store-types";
import { useResource } from "@/lib/use-resource";

import { channelName } from "./channel-names";
import { ConductorOnlyTools } from "./conductor-only";
import type { McpDependency } from "./mcp-dependencies";
import { McpDependencies } from "./mcp-dependencies-view";
import { acknowledgePluginVerdict } from "./plugins-api";
import { uploadTypesText } from "./turn-uploads";

function PermissionRow({
  icon,
  children,
}: {
  icon: IconName;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-start justify-start gap-10">
      <span className="mt-1 flex">
        <Icon name={icon} size={14} className="text-meta" />
      </span>
      <span className="min-w-0 text-14 wrap-anywhere text-text">
        {children}
      </span>
    </div>
  );
}

function access(
  t: (key: string) => string,
  reads: readonly string[],
  writes: readonly string[],
): string | null {
  if (reads.length > 0 && writes.length > 0) return t("permission.read_write");
  if (reads.length > 0) return t("permission.read");
  if (writes.length > 0) return t("permission.write");
  return null;
}

export function ManifestSection({
  perms,
  overlaps,
  conductorOnlyTools = [],
  mcpDependencies = [],
}: {
  perms: PluginPermissionsSummary;
  overlaps?: ReactNode;
  /** ADR-0423 — capabilities that run only as a workflow step. */
  conductorOnlyTools?: readonly string[];
  /** ADR 0418 — the catalogue services and tools the plugin asks to call. */
  mcpDependencies?: readonly McpDependency[];
}) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const memory = access(t, perms.memory_reads, perms.memory_writes);
  const graph = access(t, perms.graph_reads, perms.graph_writes);
  const paths = perms.public_paths ?? [];
  const memoryTrees = perms.memory_trees ?? [];
  const entitySystems = perms.graph_entity_systems ?? [];
  const kernelCapabilities = perms.kernel_capabilities ?? [];
  const resolvesDirectory = (perms.directory_resolve ?? []).includes("email");
  const directMessages = perms.direct_messages ?? null;
  const turnUploads = perms.turn_uploads ?? null;
  const budget = perms.network_rate_limit_per_minute;
  const empty =
    !memory &&
    !graph &&
    perms.network_outbound.length === 0 &&
    !perms.network_web_scanner &&
    budget === undefined &&
    !perms.secrets_runtime_write &&
    !perms.flows &&
    !perms.acquires_oauth &&
    !perms.sql &&
    memoryTrees.length === 0 &&
    entitySystems.length === 0 &&
    paths.length === 0 &&
    kernelCapabilities.length === 0 &&
    !resolvesDirectory &&
    !directMessages &&
    !turnUploads &&
    conductorOnlyTools.length === 0 &&
    mcpDependencies.length === 0;
  return (
    <SideSection title={t("permission.title")}>
      {empty ? (
        <Hint>{t("permission.none")}</Hint>
      ) : (
        <Stack gap={10}>
          {overlaps}
          {memory && (
            <PermissionRow icon="brain">
              {t("permission.memory", { access: memory })}
            </PermissionRow>
          )}
          {graph && (
            <PermissionRow icon="graph">
              {t("permission.graph", { access: graph })}
            </PermissionRow>
          )}
          {memoryTrees.length > 0 && (
            <PermissionRow icon="brain">
              {t("permission.memory_trees", { trees: memoryTrees.join(", ") })}
            </PermissionRow>
          )}
          {entitySystems.length > 0 && (
            <PermissionRow icon="graph">
              {t("permission.entity_systems", {
                systems: entitySystems.join(", "),
              })}
            </PermissionRow>
          )}
          {perms.network_outbound.length > 0 && (
            <PermissionRow icon="external">
              {t("permission.outbound", {
                hosts: perms.network_outbound.join(", "),
              })}
            </PermissionRow>
          )}
          {perms.network_web_scanner && (
            <PermissionRow icon="external">
              {perms.network_default_audit_mode === "public-web"
                ? t("permission.web_scanner_public")
                : t("permission.web_scanner")}
            </PermissionRow>
          )}
          {budget !== undefined && (
            <PermissionRow icon="clock">
              {t("permission.rate_limit", { count: budget })}
            </PermissionRow>
          )}
          {perms.secrets_runtime_write && (
            <PermissionRow icon="key">
              {t("permission.secrets_runtime")}
            </PermissionRow>
          )}
          {perms.flows && (
            <PermissionRow icon="key">{t("permission.flows")}</PermissionRow>
          )}
          {perms.acquires_oauth && (
            <PermissionRow icon="plug">{t("permission.oauth")}</PermissionRow>
          )}
          {perms.sql && (
            <PermissionRow icon="box">
              {t("permission.sql", { ledger: perms.sql.ledger })}
            </PermissionRow>
          )}
          {perms.sql && <Hint>{t("permission.sql_not_granted")}</Hint>}
          {resolvesDirectory && (
            <PermissionRow icon="users">
              {t("permission.directory")}
            </PermissionRow>
          )}
          {turnUploads && (
            <PermissionRow icon="upload">
              {t("permission.turn_uploads", {
                types: uploadTypesText(turnUploads.media_types),
                size: format.number(turnUploads.max_bytes / 1_048_576, {
                  maximumFractionDigits: 1,
                }),
              })}
            </PermissionRow>
          )}
          <ConductorOnlyTools tools={conductorOnlyTools} />
          <McpDependencies dependencies={mcpDependencies} />
          {directMessages && (
            <InlineNotice tone="warn" title={t("permission.direct_messages")}>
              <Stack gap={6}>
                <span>
                  {t("permission.direct_messages_body", {
                    channels: directMessages.channels
                      .map(channelName)
                      .join(", "),
                  })}
                </span>
                <span>
                  {t("permission.direct_messages_reason", {
                    reason: directMessages.reason,
                  })}
                </span>
                <span>{t("permission.direct_messages_not_granted")}</span>
              </Stack>
            </InlineNotice>
          )}
          {paths.length > 0 && (
            <InlineNotice tone="warn" title={t("permission.public_paths")}>
              <Stack gap={6}>
                <span>{t("permission.public_paths_body")}</span>
                {paths.map((path) => (
                  <Code key={path}>{path}</Code>
                ))}
                <span>{t("permission.public_paths_not_granted")}</span>
              </Stack>
            </InlineNotice>
          )}
          {kernelCapabilities.length > 0 && (
            <InlineNotice
              tone="warn"
              title={t("permission.kernel_capabilities")}
            >
              <Stack gap={6}>
                <span>{t("permission.kernel_capabilities_body")}</span>
                {kernelCapabilities.map((id) => (
                  <Code key={id}>{id}</Code>
                ))}
                <span>{t("permission.kernel_capabilities_not_granted")}</span>
              </Stack>
            </InlineNotice>
          )}
        </Stack>
      )}
    </SideSection>
  );
}

export function ScanSection({
  pluginId,
  verdict,
  onChanged,
}: {
  pluginId: string;
  verdict: PluginVerdict;
  onChanged: () => void;
}) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);
  const acknowledged = verdict.acknowledgement !== null;

  const acknowledge = async () => {
    setBusy(true);
    setError(undefined);
    await acknowledgePluginVerdict(pluginId)
      .then(onChanged)
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  };

  return (
    <SideSection title={t("scan.title")}>
      <Stack gap={6}>
        <ScanVerdict verdict={verdict.severity} acknowledged={acknowledged} />
        <Hint>{t("scan.advisory")}</Hint>
        {verdict.rationale && <Hint>{supportDetail(verdict.rationale)}</Hint>}
        {verdict.findings.length > 0 && (
          <Stack gap={6}>
            {verdict.findings.map((finding, index) => (
              <span key={index} className="text-13 wrap-anywhere text-text">
                <Code size={12} color="meta">
                  {finding.code}
                </Code>{" "}
                {finding.message}
                {finding.file ? (
                  <>
                    {" · "}
                    <Code size={12} color="meta">
                      {finding.file}
                    </Code>
                  </>
                ) : null}
              </span>
            ))}
          </Stack>
        )}
        {verdict.acknowledgement && (
          <Hint>
            {t("scan.acknowledged", {
              by: verdict.acknowledgement.by,
              at: format.dateTime(new Date(verdict.acknowledgement.at), {
                dateStyle: "short",
                timeStyle: "short",
              }),
            })}
          </Hint>
        )}
        {!acknowledged && canAcknowledge(verdict.severity) && (
          <ScanAcknowledge
            verdict={verdict.severity}
            busy={busy}
            onAcknowledge={() => void acknowledge()}
          />
        )}
        {error !== undefined && <ErrorBlock error={error} />}
      </Stack>
    </SideSection>
  );
}

function manifestSchema(manifest: unknown): string | null {
  if (typeof manifest !== "object" || manifest === null) return null;
  const value = (manifest as Record<string, unknown>)["schema_version"];
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : null;
}

export function MetaSection({
  plugin,
  manifest,
}: {
  plugin: Plugin;
  manifest: unknown;
}) {
  const t = useTranslations("plugins");
  const appVersion = useAppVersion();
  const categories = plugin.categories.filter((entry) => entry !== "legacy");
  const schema = manifestSchema(manifest);
  return (
    <SideSection title={t("meta.title")}>
      <FactGrid columns={2}>
        <Fact label={t("meta.license")}>{plugin.license}</Fact>
        <Fact label={t("meta.core")}>
          <Code>{plugin.compat_core}</Code>
        </Fact>
        {categories.length > 0 && (
          <Fact label={t("meta.categories")}>{categories.join(", ")}</Fact>
        )}
        {plugin.authors.length > 0 && (
          <Fact label={t("meta.author")}>
            <Stack gap={4}>
              {plugin.authors.map((author) =>
                author.url ? (
                  <TextLink key={author.name} href={author.url} external>
                    {author.name}
                  </TextLink>
                ) : (
                  <span key={author.name}>
                    {author.name}
                    {author.email ? (
                      <>
                        <br />
                        <Code size={12} color="meta">
                          {author.email}
                        </Code>
                      </>
                    ) : null}
                  </span>
                ),
              )}
            </Stack>
          </Fact>
        )}
        {plugin.source && (
          <Fact label={t("meta.origin")}>{plugin.source.name}</Fact>
        )}
        {plugin.source && (
          <Fact label={t("meta.sha256")}>
            <Code>{`${plugin.source.sha256.slice(0, 6)}…${plugin.source.sha256.slice(-4)}`}</Code>
          </Fact>
        )}
        <Fact label={t("meta.version")}>
          <Code>{plugin.version}</Code>
        </Fact>
        {plugin.latest_version !== plugin.version && (
          <Fact label={t("meta.latest_version")}>
            <Code>{plugin.latest_version}</Code>
          </Fact>
        )}
        <Fact label={t("meta.manifest")}>
          {schema
            ? t("meta.manifest_schema", { version: schema })
            : t("meta.manifest_legacy")}
        </Fact>
        {appVersion !== UNKNOWN_VERSION && (
          <Fact label={t("meta.app_version")}>
            <Code>{appVersion}</Code>
          </Fact>
        )}
      </FactGrid>
    </SideSection>
  );
}

export function DeveloperSection({ plugin }: { plugin: Plugin }) {
  const t = useTranslations("plugins");
  const provides = plugin.provides ?? [];
  const requires = plugin.requires ?? [];
  const targets = plugin.integrations_summary;
  if (provides.length + requires.length + targets.length === 0) return null;
  const list = (items: readonly string[]) => (
    <Stack gap={4}>
      {items.map((item) => (
        <Code key={item} size={12} color="text">
          {item}
        </Code>
      ))}
    </Stack>
  );
  return (
    <SideSection title={t("developer.title")}>
      <details className="text-13 text-text">
        <summary className="cursor-pointer text-meta">
          {t("developer.show")}
        </summary>
        <Stack gap={12} className="mt-10">
          {provides.length > 0 && (
            <Fact label={t("developer.provides")}>{list(provides)}</Fact>
          )}
          {requires.length > 0 && (
            <Fact label={t("developer.requires")}>
              <Stack gap={6}>
                {list(requires)}
                <Hint>{t("developer.install_hint")}</Hint>
              </Stack>
            </Fact>
          )}
          {targets.length > 0 && (
            <Fact label={t("developer.targets")}>{targets.join(", ")}</Fact>
          )}
        </Stack>
      </details>
    </SideSection>
  );
}

function detectorText(
  detector: PrivacyNameDetector,
  t: (key: string) => string,
): string {
  if (detector.state === "unconfigured") return t("detector.off");
  if (detector.state === "unreachable") return t("detector.unreachable");
  if (detector.source === "setup") return t("detector.active_setup");
  if (detector.source === "env") return t("detector.active_env");
  return t("detector.active");
}

/** Only on the Privacy Shield. Silent while unknown. */
export function NameDetectorSection() {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const posture = useResource(() => getPrivacyPosture(), []);
  const detector = posture.data?.name_detector;
  if (!detector) return null;
  return (
    <SideSection title={t("detector.title")}>
      <Stack gap={6}>
        <span className="text-14 leading-[1.5] text-text">
          {detectorText(detector, t)}
        </span>
        {detector.prompt_masking === false && (
          <Hint>{t("detector.prompt_masking_off")}</Hint>
        )}
        {detector.last_failure_at && (
          <Hint>
            {t("detector.last_failure", {
              when: format.dateTime(new Date(detector.last_failure_at), {
                dateStyle: "medium",
                timeStyle: "short",
              }),
            })}
          </Hint>
        )}
      </Stack>
    </SideSection>
  );
}
