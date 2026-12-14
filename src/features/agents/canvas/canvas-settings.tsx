"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Hint,
  KeyValueRow,
  Modal,
  Mono,
  Select,
  Stack,
  Status,
  Switch,
  TextArea,
  TextInput,
  TextLink,
} from "@/components/ui";
import { type AdminAgentDto, patchAdminAgent } from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import { getConfigRevisions } from "../detail/availability-logic";
import { AREA_MAX, reportsArea, saveAgentArea } from "./canvas-api";
import { holdsPlugin } from "./canvas-dialogs";
import { externalName, externalUrl } from "./canvas-fold";
import type { AgentData, ChannelData, SystemData } from "./canvas-model";
import { channelTypeLabel } from "./canvas-nodes";

const NAME_MAX = 120;
const DESCRIPTION_MAX = 2000;
/** Select value of „no binding“: the chat falls to the default. */
const NO_AGENT = "\u0000none";

const agentHref = (slug: string, tab?: string) =>
  `/agents/all/${encodeURIComponent(slug)}${tab ? `?tab=${tab}` : ""}`;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-8 border-t border-line pt-14">
      <span className="text-13 font-medium text-ink">{title}</span>
      {children}
    </div>
  );
}

function Rows({ children }: { children: ReactNode }) {
  return <div className="flex flex-col">{children}</div>;
}

/** The pages of the agent that hold what the dialog does not. */
const AGENT_PAGES = ["identity", "model", "availability", "plugins", "tools"];
const MODERATOR_PAGES = ["identity", "model", "engine", "moderation"];

/**
 * The few settings of an agent that fit a dialog: its name, what it is for
 * and the area it is filed under in the org chart. Everything else is one
 * step away, and so is a test chat.
 */
export function AgentSettingsModal({
  data,
  agent,
  areas = [],
  errorText,
  onSaved,
  onTestChat,
  onClose,
}: {
  data: AgentData;
  agent: AdminAgentDto | undefined;
  /** Areas the instance already uses, offered while typing. */
  areas?: readonly string[];
  errorText: (cause: unknown) => string;
  onSaved: () => Promise<void>;
  onTestChat: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("agent_canvas");
  const to = useTranslations("agent_org");
  const tGlobal = useTranslations("global");
  const [name, setName] = useState(data.name);
  const [description, setDescription] = useState(agent?.description ?? "");
  const [area, setArea] = useState(data.area ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const withArea = reportsArea(agent);
  // ADR 0277: the area write carries the revision it was read at.
  const revisions = useResource(
    () =>
      withArea
        ? getConfigRevisions(data.slug)
        : Promise.resolve<Readonly<Record<string, number>>>({}),
    [data.slug, withArea],
  );

  const nextArea = area.trim().replace(/\s+/g, " ") || null;
  const areaChanged = withArea && nextArea !== data.area;
  const textChanged =
    name.trim() !== data.name ||
    description.trim() !== (agent?.description ?? "").trim();
  const ready = (textChanged || areaChanged) && name.trim().length > 0;

  async function write() {
    if (textChanged) {
      await patchAdminAgent(data.slug, {
        name: name.trim(),
        description: description.trim() || null,
      });
    }
    if (areaChanged) {
      const revision =
        revisions.data?.["area"] ?? (revisions.data ? 0 : undefined);
      await saveAgentArea(data.slug, nextArea, revision);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    await write()
      .then(async () => {
        await onSaved();
        onClose();
      })
      .catch((cause: unknown) => setError(errorText(cause)));
    setBusy(false);
  }

  const pages = data.moderator ? MODERATOR_PAGES : AGENT_PAGES;

  return (
    <Modal
      open
      width={620}
      onClose={busy ? undefined : onClose}
      title={data.name}
      description={t(data.moderator ? "node.moderator" : "node.agent")}
      footer={
        <>
          {data.enabled && !data.moderator && (
            <Button icon="play" disabled={busy} onClick={onTestChat}>
              {t("node.test_chat")}
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {tGlobal("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!ready}
            loading={busy}
            onClick={() => void save()}
          >
            {t("button.save")}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        <Field label={t("settings.name")} required>
          <TextInput
            value={name}
            maxLength={NAME_MAX}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field label={t("settings.description")}>
          <TextArea
            value={description}
            maxLength={DESCRIPTION_MAX}
            disabled={busy}
            rows={3}
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
        {withArea && (
          <Field label={to("area.field")} hint={to("area.field_hint")}>
            <TextInput
              value={area}
              maxLength={AREA_MAX}
              disabled={busy}
              list={`areas-${data.slug}`}
              placeholder={to("area.none")}
              onChange={(event) => setArea(event.target.value)}
            />
            <datalist id={`areas-${data.slug}`}>
              {areas.map((entry) => (
                <option key={entry} value={entry} />
              ))}
            </datalist>
          </Field>
        )}
        {error && <ErrorBlock what={error} />}
        <Rows>
          <KeyValueRow label={t("inspector.slug")}>
            <Mono size={13}>{data.slug}</Mono>
          </KeyValueRow>
          <KeyValueRow label={t("inspector.status")}>
            <Status tone={data.enabled ? "ok" : "rest"}>
              {t(data.enabled ? "inspector.enabled" : "node.disabled")}
            </Status>
          </KeyValueRow>
          <KeyValueRow label={t("inspector.model")}>
            {data.model ? <Mono size={13}>{data.model}</Mono> : "–"}
          </KeyValueRow>
          {!data.moderator && (
            <>
              <KeyValueRow label={t("inspector.bindings")}>
                <span className="tabular-nums">
                  {agent?.bindings.length ?? 0}
                </span>
              </KeyValueRow>
              <KeyValueRow label={t("settings.plugins")}>
                <span className="tabular-nums">
                  {agent?.plugins.filter((row) => row.enabled).length ?? 0}
                </span>
              </KeyValueRow>
            </>
          )}
        </Rows>
        <Section title={t("settings.more_title")}>
          <Hint>{t("settings.more_hint")}</Hint>
          <div className="flex flex-wrap items-center gap-x-16 gap-y-8">
            {pages.map((tab) => (
              <TextLink
                key={tab}
                href={agentHref(data.slug, tab)}
                icon="arrow-right"
              >
                {t(`settings.page.${tab}`)}
              </TextLink>
            ))}
          </div>
        </Section>
      </Stack>
    </Modal>
  );
}

/** A system and who may reach it: each switch is one grant, written at once. */
export function SystemSettingsModal({
  data,
  agents,
  busy,
  onGrant,
  onClose,
}: {
  data: SystemData;
  /** Agents that can hold a plugin. */
  agents: readonly AdminAgentDto[];
  busy: boolean;
  onGrant: (agentSlug: string, pluginId: string, enabled: boolean) => void;
  onClose: () => void;
}) {
  const t = useTranslations("agent_canvas");
  const isServer = data.type === "mcp_server";
  const kind = isServer
    ? t("node.mcp_server")
    : data.pluginKind && t.has(`plugin_kind.${data.pluginKind}`)
      ? t(`plugin_kind.${data.pluginKind}`)
      : t("node.plugin");
  return (
    <Modal
      open
      width={620}
      onClose={onClose}
      title={data.name}
      description={kind}
      footer={
        <>
          <TextLink
            href={
              isServer
                ? `/capabilities/mcp?server=${encodeURIComponent(data.ref)}`
                : `/capabilities/plugins/${encodeURIComponent(data.ref)}`
            }
            icon="arrow-right"
          >
            {t(isServer ? "inspector.open_mcp" : "inspector.open_plugin")}
          </TextLink>
          <span className="flex-1" />
          <Button variant="primary" onClick={onClose}>
            {t("button.close")}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        <Rows>
          <KeyValueRow label={t("inspector.id")}>
            <Mono size={13}>{data.ref}</Mono>
          </KeyValueRow>
          {data.version && (
            <KeyValueRow label={t("inspector.version")}>
              <Mono size={13}>{data.version}</Mono>
            </KeyValueRow>
          )}
          {isServer && (
            <KeyValueRow label={t("inspector.status")}>
              <Status tone={data.disabled ? "rest" : "ok"}>
                {t(data.disabled ? "node.disabled" : "inspector.enabled")}
              </Status>
            </KeyValueRow>
          )}
        </Rows>
        {data.missing && <Hint>{t("inspector.package_missing")}</Hint>}
        <Section title={t("settings.externals_title")}>
          {data.hosts.length === 0 ? (
            <Hint>{t("settings.externals_none")}</Hint>
          ) : (
            <Rows>
              {data.hosts.map((host) => {
                const url = externalUrl(host);
                return (
                  <KeyValueRow key={host} label={externalName(host)}>
                    {url ? (
                      <TextLink href={url} external icon="external">
                        {url}
                      </TextLink>
                    ) : (
                      <Mono size={13}>{host}</Mono>
                    )}
                  </KeyValueRow>
                );
              })}
            </Rows>
          )}
          <Hint>{t("settings.externals_hint")}</Hint>
        </Section>
        <Section title={t("settings.grants_title")}>
          {isServer ? (
            <Hint>{t("inspector.mcp_hint")}</Hint>
          ) : data.missing ? null : agents.length === 0 ? (
            <Hint>{t("dialog.agent_none")}</Hint>
          ) : (
            <Stack gap={10}>
              {agents.map((agent) => (
                <Switch
                  key={agent.slug}
                  checked={holdsPlugin(agent, data.ref)}
                  disabled={busy}
                  label={agent.name}
                  description={agent.slug}
                  onChange={(next) => onGrant(agent.slug, data.ref, next)}
                />
              ))}
              <Hint>{t("settings.grants_hint")}</Hint>
            </Stack>
          )}
        </Section>
      </Stack>
    </Modal>
  );
}

/** A channel and where each of its chats goes, changed in place. */
export function ChannelSettingsModal({
  data,
  agents,
  busy,
  onBind,
  onAdd,
  onClose,
}: {
  data: ChannelData;
  /** Agents a binding can name. */
  agents: readonly AdminAgentDto[];
  busy: boolean;
  onBind: (channelKey: string, agentSlug: string | null) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("agent_canvas");
  const options = [
    { value: NO_AGENT, label: t("settings.no_binding") },
    ...agents.map((agent) => ({
      value: agent.slug,
      label: agent.name,
      text: agent.name,
    })),
  ];
  return (
    <Modal
      open
      width={620}
      onClose={onClose}
      title={channelTypeLabel(data.channelType)}
      description={t("node.channel")}
      footer={
        <>
          <TextLink href="/agents/channels" icon="arrow-right">
            {t("inspector.open_routing")}
          </TextLink>
          <span className="flex-1" />
          <Button variant="primary" onClick={onClose}>
            {t("button.close")}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        <Rows>
          <KeyValueRow label={t("inspector.channel_type")}>
            <Mono size={13}>{data.channelType}</Mono>
          </KeyValueRow>
          <KeyValueRow label={t("inspector.plugin")}>
            {data.pluginId ? <Mono size={13}>{data.pluginId}</Mono> : "–"}
          </KeyValueRow>
        </Rows>
        <Section title={t("settings.chats_title")}>
          {data.chats.length === 0 ? (
            <Hint>{t("inspector.channel_empty")}</Hint>
          ) : (
            <Stack gap={8}>
              {data.chats.map((row) => (
                <div
                  key={row.key}
                  className="grid grid-cols-[minmax(0,1fr)_240px] items-center gap-12"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="overflow-hidden text-13 text-ellipsis whitespace-nowrap text-ink">
                      {row.label}
                    </span>
                    <span className="overflow-hidden font-mono text-11 text-ellipsis whitespace-nowrap text-meta">
                      {row.key}
                    </span>
                  </span>
                  <Select
                    aria-label={t("settings.binding_of", { name: row.label })}
                    value={row.boundSlug ?? NO_AGENT}
                    disabled={busy || row.stale}
                    options={
                      row.boundSlug !== null &&
                      !agents.some((agent) => agent.slug === row.boundSlug)
                        ? [
                            ...options,
                            { value: row.boundSlug, label: row.boundSlug },
                          ]
                        : options
                    }
                    onChange={(next) =>
                      onBind(row.key, next === NO_AGENT ? null : next)
                    }
                  />
                </div>
              ))}
              <Hint>{t("settings.chats_hint")}</Hint>
            </Stack>
          )}
          <div>
            <TextLink icon="plus" onClick={busy ? undefined : onAdd}>
              {t("inspector.add_binding")}
            </TextLink>
          </div>
        </Section>
      </Stack>
    </Modal>
  );
}
