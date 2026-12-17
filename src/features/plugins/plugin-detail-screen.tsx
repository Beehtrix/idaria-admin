"use client";

import { notFound } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import {
  Callout,
  Code,
  ErrorBlock,
  Hint,
  InlineNotice,
  Page,
  Pane,
  Prose,
  Skeleton,
  SkeletonLines,
  Stack,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
} from "@/components/ui";
import { holdsBaseModulesOnly } from "@/features/agents/shared/agent-reach-lines";
import { listAdminAgents } from "@/lib/core/agents";
import { ApiError, getStorePlugin } from "@/lib/core/api";
import { pickLocalized } from "@/lib/core/localized";
import { PRIVACY_SHIELD_ID } from "@/lib/core/privacy-shield";
import { providerAdminLink } from "@/lib/core/provider-admin-link";
import type {
  Plugin,
  PluginActionStatus,
  PluginKind,
  StoreGetResponse,
} from "@/lib/core/store-types";
import { useResource } from "@/lib/use-resource";

import { declaresAccessScopes } from "./access-scopes";
import { AccessScopesPane } from "./access-scopes-pane";
import { activationCopyCode } from "./activation-codes";
import { AuditModePane } from "./audit-mode-pane";
import { ConfirmUpdateNotice } from "./confirm-update-notice";
import {
  EntitySystemOverlapNotice,
  useEntitySystemOverlaps,
} from "./entity-system-overlap-notice";
import { GrantToAgents } from "./grant-to-agents";
import { GrantsPane } from "./grants-pane";
import { LegacyKindNotice } from "./legacy-kind-notice";
import { mcpDependenciesOf } from "./mcp-dependencies";
import { PluginHeader } from "./plugin-header";
import {
  DeveloperSection,
  ManifestSection,
  MetaSection,
  NameDetectorSection,
  ScanSection,
} from "./plugin-sidebar";
import { detailSituation } from "./plugin-situation";
import { ActivationNotice, OkNotice, PluginMarkdown } from "./plugin-text";
import { adminUiSrc } from "./plugins-api";
import { PrivacyModePane } from "./privacy-mode-pane";
import { ReadershipPane } from "./readership-pane";
import { SelfExtensionPane } from "./self-extension-pane";
import { SetupFieldsPane } from "./setup-fields-pane";

const ATTACHABLE: ReadonlySet<PluginKind> = new Set<PluginKind>([
  "agent",
  "tool",
]);

const PROVIDER_CTA = {
  alreadyProvidedCta: "configure_provider",
  alreadyProvidedCtaEmbedding: "configure_embedding",
  alreadyProvidedCtaTranscription: "configure_transcription",
} as const;

function isInstalled(plugin: Plugin): boolean {
  return (
    plugin.install_state === "installed" ||
    plugin.install_state === "update-available"
  );
}

/** Offered to agents only once the plugin runs: setup and errors come first. */
function isRunning(plugin: Plugin): boolean {
  const state = plugin.readiness?.state;
  return (
    state !== "errored" &&
    state !== "connection_failed" &&
    state !== "config_required" &&
    state !== "awaiting_llm"
  );
}

/** Polls the plugin's own report. Starts with the server value. */
function useActionStatus(
  pluginId: string,
  initial: PluginActionStatus | undefined,
): PluginActionStatus | undefined {
  const [polled, setPolled] = useState<{
    status: PluginActionStatus | undefined;
  } | null>(null);
  useEffect(() => {
    const timer = window.setInterval(() => {
      void getStorePlugin(pluginId)
        .then((detail) => {
          setPolled({ status: detail.plugin.action_status });
          return detail;
        })
        .catch(() => undefined);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [pluginId]);
  return polled ? polled.status : initial;
}

function ActionStatusNotice({ status }: { status: PluginActionStatus }) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  if (status.state === "ok") {
    if (!status.title) return null;
    return (
      <OkNotice title={status.title}>
        {status.checked_at
          ? format.dateTime(new Date(status.checked_at), {
              dateStyle: "short",
              timeStyle: "short",
            })
          : status.detail}
      </OkNotice>
    );
  }
  const error = status.state === "error";
  return (
    <InlineNotice
      tone={error ? "down" : "warn"}
      title={status.title ?? t(error ? "action.error" : "action.needs_action")}
    >
      {status.detail}
    </InlineNotice>
  );
}

function NextSteps({
  plugin,
  attachedTo,
  onReload,
}: {
  plugin: Plugin;
  /** `null`: the agents could not be read. */
  attachedTo: string[] | null;
  onReload: () => void;
}) {
  const t = useTranslations("plugins");
  const format = useFormatter();
  const readiness = plugin.readiness;
  const state = readiness?.state;

  if (
    state === "errored" &&
    activationCopyCode(readiness?.error_code) === "update_confirmation_required"
  ) {
    return (
      <ConfirmUpdateNotice
        pluginId={plugin.id}
        pluginName={plugin.name}
        version={plugin.version}
        detail={readiness?.error_detail ?? null}
        onConfirmed={onReload}
      />
    );
  }
  if (state === "errored") {
    return (
      <ActivationNotice
        code={readiness?.error_code}
        detail={readiness?.error_detail ?? null}
      />
    );
  }
  if (state === "connection_failed") return null;
  if (state === "config_required") {
    return (
      <InlineNotice
        tone="warn"
        title={t("next.setup", { name: plugin.name })}
        actions={
          <TextLink href="#setup-fields" icon="arrow-right">
            {t("next.to_setup", {
              count: readiness?.missing_fields.length ?? 0,
            })}
          </TextLink>
        }
      />
    );
  }
  if (state === "awaiting_llm") {
    return (
      <InlineNotice
        tone="warn"
        title={t("next.llm", { name: plugin.name })}
        actions={
          <TextLink href="/system/llm" icon="arrow-right">
            {t("next.to_llm")}
          </TextLink>
        }
      />
    );
  }

  const links = (
    <>
      <TextLink href="/agents/all" icon="arrow-right">
        {t("next.to_agents")}
      </TextLink>
      <TextLink href="/workbench/chat" icon="arrow-right">
        {t("next.to_chat")}
      </TextLink>
    </>
  );

  if (ATTACHABLE.has(plugin.kind)) {
    if (attachedTo === null) {
      return (
        <OkNotice title={t("next.running_title")} actions={links}>
          {t("next.attached_unknown")}
        </OkNotice>
      );
    }
    return attachedTo.length > 0 ? (
      <OkNotice title={t("next.attached_title")} actions={links}>
        {t("next.attached", { agents: format.list(attachedTo) })}
      </OkNotice>
    ) : (
      <OkNotice title={t("next.running_title")} actions={links}>
        {t("next.attach", { name: plugin.name })}
      </OkNotice>
    );
  }
  return (
    <OkNotice title={t("next.running_title")}>
      {plugin.kind === "integration"
        ? t("next.integration")
        : t("next.running", { name: plugin.name })}
    </OkNotice>
  );
}

function DeclaredFields({ plugin }: { plugin: Plugin }) {
  const t = useTranslations("plugins");
  const locale = useLocale();
  if (plugin.setup_fields.length === 0) return null;
  return (
    <Pane flush title={t("setup.declared_title")}>
      <TableScroll>
        <Table>
          <thead>
            <tr>
              <Th>{t("setup.column_field")}</Th>
              <Th>{t("setup.column_key")}</Th>
              <Th>{t("setup.column_type")}</Th>
            </tr>
          </thead>
          <tbody>
            {plugin.setup_fields.map((field) => (
              <tr key={field.key}>
                <Td strong>
                  {pickLocalized(field.label, locale) ?? field.key}
                </Td>
                <Td>
                  <Code color="text">{field.key}</Code>
                </Td>
                <Td>
                  <Code color="text">{field.type}</Code>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableScroll>
    </Pane>
  );
}

function InstallInfo({ detail }: { detail: StoreGetResponse }) {
  const t = useTranslations("plugins");
  const reasons = detail.blocking_reasons ?? [];
  const provider = detail.blocked_by_active_provider;
  if (detail.install_available && !provider) return null;
  const link = provider ? providerAdminLink(provider.capability) : null;
  return (
    <InlineNotice
      tone="warn"
      title={t("install.blocked")}
      actions={
        link ? (
          <TextLink href={link.href} icon="arrow-right">
            {t(`install.${PROVIDER_CTA[link.ctaKey]}`)}
          </TextLink>
        ) : undefined
      }
    >
      <Stack gap={4}>
        {reasons.map((reason, index) => (
          <span key={reason}>
            {index + 1}. {reason}
          </span>
        ))}
        {provider && (
          <span>
            {t("install.already_provided", { owner: provider.owner_id })}
          </span>
        )}
      </Stack>
    </InlineNotice>
  );
}

/** The manifest block with the entity-system overlap read next to it. */
function ManifestWithOverlap({ plugin }: { plugin: Plugin }) {
  const { overlaps, unavailable } = useEntitySystemOverlaps(plugin);
  return (
    <ManifestSection
      perms={plugin.permissions_summary}
      conductorOnlyTools={plugin.conductor_only_tools}
      mcpDependencies={mcpDependenciesOf(plugin)}
      overlaps={
        <EntitySystemOverlapNotice
          overlaps={overlaps}
          unavailable={unavailable}
        />
      }
    />
  );
}

function DetailSkeleton() {
  return (
    <Page>
      <Skeleton height={80} />
      <div className="grid grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)] items-start gap-20">
        <Stack gap={20}>
          <Skeleton height={220} />
          <Skeleton height={160} />
        </Stack>
        <Pane pad={16}>
          <SkeletonLines />
        </Pane>
      </div>
    </Page>
  );
}

export function PluginDetailScreen({
  pluginId,
  connected,
  reason,
}: {
  pluginId: string;
  connected?: string;
  reason?: string;
}) {
  const t = useTranslations("plugins");
  const locale = useLocale();
  const resource = useResource(() => getStorePlugin(pluginId), [pluginId]);
  const detail = resource.data;
  const plugin = detail?.plugin;
  const agents = useResource(
    () =>
      plugin && isInstalled(plugin) && ATTACHABLE.has(plugin.kind)
        ? listAdminAgents()
        : Promise.resolve(null),
    [plugin?.id, plugin?.install_state],
  );
  const action = useActionStatus(pluginId, plugin?.action_status);
  const [adminOpen, setAdminOpen] = useState(false);
  // Both halves of the consent surface share one revision (ADR 0424): a save
  // in one makes the other read its view again.
  const [grantSaves, setGrantSaves] = useState(0);
  const [accessSaves, setAccessSaves] = useState(0);
  // An update is running: the manifest shown may be about to change.
  const [updating, setUpdating] = useState(false);

  if (resource.error instanceof ApiError && resource.error.status === 404) {
    notFound();
  }
  if (!detail || !plugin) {
    if (resource.error !== undefined) {
      return (
        <Page>
          <ErrorBlock
            title={t("detail.load_failed")}
            error={resource.error}
            onRetry={() => void resource.reload()}
          />
        </Page>
      );
    }
    return <DetailSkeleton />;
  }

  const installed = isInstalled(plugin);
  const reload = () => void resource.reload();
  const description =
    pickLocalized(plugin.description_localized, locale) ?? plugin.description;
  const guide = pickLocalized(plugin.setup_guide, locale);
  const attachedTo =
    agents.error !== undefined
      ? null
      : (agents.data?.agents ?? [])
          .filter(
            (agent) =>
              // ADR-0366 — the instance default does not use its stored rows.
              !holdsBaseModulesOnly(agent) &&
              agent.plugins.some(
                (entry) => entry.id === plugin.id && entry.enabled,
              ),
          )
          .map((agent) => agent.name);
  const attachable = installed && ATTACHABLE.has(plugin.kind);
  const situation = detailSituation(t, {
    plugin: { ...plugin, action_status: action },
    attachable,
    attached:
      attachable && attachedTo && agents.data ? attachedTo.length : undefined,
    installBlocked:
      !detail.install_available || Boolean(detail.blocked_by_active_provider),
  });

  const descriptionPane = (
    <Pane title={t("detail.description")} pad={20} gap={16}>
      <Stack>
        <Prose>{description || t("detail.no_description")}</Prose>
        {guide && (
          <Callout title={t("detail.guide")}>
            <PluginMarkdown source={guide} />
          </Callout>
        )}
      </Stack>
    </Pane>
  );

  return (
    <Page>
      <PluginHeader
        detail={detail}
        situation={situation}
        adminOpen={adminOpen}
        onToggleAdmin={() => setAdminOpen((open) => !open)}
        onReload={resource.reload}
        onUpdatingChange={setUpdating}
      />
      {connected === "ok" && <OkNotice title={t("oauth.connected")} />}
      {connected === "error" && (
        <InlineNotice tone="down" title={t("oauth.failed")}>
          {reason ? t("oauth.failed_reason", { reason }) : undefined}
        </InlineNotice>
      )}
      {adminOpen && plugin.admin_ui_path ? (
        <Pane flush title={t("admin_ui.title", { plugin: plugin.name })}>
          <iframe
            title={t("admin_ui.title", { plugin: plugin.name })}
            src={adminUiSrc(plugin.admin_ui_path)}
            className="block h-[75vh] w-full border-0 bg-lit"
          />
        </Pane>
      ) : (
        <div className="grid grid-cols-1 items-start gap-20 min-[1080px]:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
          <div className="flex min-w-0 flex-col gap-20">
            <LegacyKindNotice
              kind={plugin.kind}
              retiredKind={plugin.retired_kind}
            />
            {!installed && <InstallInfo detail={detail} />}
            {installed && action && <ActionStatusNotice status={action} />}
            {installed && (
              <NextSteps
                plugin={plugin}
                attachedTo={attachedTo}
                onReload={reload}
              />
            )}
            {installed && isRunning(plugin) && (
              <GrantToAgents
                pluginId={plugin.id}
                pluginName={plugin.name}
                uploadTypes={
                  plugin.permissions_summary.turn_uploads?.media_types ?? null
                }
              />
            )}
            {!installed && descriptionPane}
            {!installed && <DeclaredFields plugin={plugin} />}
            {installed && plugin.setup_fields.length > 0 && (
              <SetupFieldsPane
                pluginId={plugin.id}
                fields={plugin.setup_fields}
                onChanged={reload}
              />
            )}
            {installed && <PrivacyModePane pluginId={plugin.id} />}
            {installed && (
              <GrantsPane
                pluginId={plugin.id}
                refresh={accessSaves}
                onChanged={() => {
                  reload();
                  setGrantSaves((count) => count + 1);
                }}
              />
            )}
            {installed && (
              <AccessScopesPane
                pluginId={plugin.id}
                expected={declaresAccessScopes(plugin.permissions_summary)}
                refresh={grantSaves}
                onSaved={() => setAccessSaves((count) => count + 1)}
              />
            )}
            {installed && <ReadershipPane pluginId={plugin.id} />}
            {installed && plugin.permissions_summary.network_web_scanner && (
              <AuditModePane
                pluginId={plugin.id}
                declaredDefault={
                  plugin.permissions_summary.network_default_audit_mode
                }
                refreshing={updating || resource.loading}
              />
            )}
            {installed && descriptionPane}
          </div>
          <div className="flex min-w-0 flex-col gap-24">
            {plugin.install_state === "installed" &&
              (detail.has_builder_draft ||
                detail.has_self_extension_templates) && (
                <SelfExtensionPane
                  pluginId={plugin.id}
                  canEditSpec={detail.has_builder_draft === true}
                  onChanged={reload}
                />
              )}
            <ManifestWithOverlap plugin={plugin} />
            {detail.verdict && (
              <ScanSection
                pluginId={plugin.id}
                verdict={detail.verdict}
                onChanged={reload}
              />
            )}
            {installed && plugin.id === PRIVACY_SHIELD_ID && (
              <NameDetectorSection />
            )}
            <MetaSection plugin={plugin} manifest={detail.manifest} />
            <DeveloperSection plugin={plugin} />
            {plugin.incompatibility_reasons &&
              plugin.incompatibility_reasons.length > 0 && (
                <Stack gap={4}>
                  {plugin.incompatibility_reasons.map((entry) => (
                    <Hint key={entry}>{entry}</Hint>
                  ))}
                </Stack>
              )}
          </div>
        </div>
      )}
    </Page>
  );
}
