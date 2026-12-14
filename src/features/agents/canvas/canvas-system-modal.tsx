"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Hint,
  Modal,
  Select,
  Stack,
  TextLink,
} from "@/components/ui";
import type { AdminAgentDto } from "@/lib/core/agents";

import { holdsPlugin } from "./canvas-dialogs";
import type { SystemData } from "./canvas-model";

export type SystemPrefill = { agentSlug?: string; pluginId?: string };

/**
 * Gives an orchestrator a plugin without drawing, and leads to where a new
 * system comes from: a new MCP server, or a plugin from the store.
 */
export function CanvasSystemModal({
  agents,
  plugins,
  prefill,
  errorText,
  onSubmit,
  onAddServer,
  onClose,
}: {
  /** Agents that can hold a plugin. */
  agents: readonly AdminAgentDto[];
  plugins: readonly SystemData[];
  prefill: SystemPrefill;
  errorText: (cause: unknown) => string;
  /** Rejects with the cause when the write fails. */
  onSubmit: (agentSlug: string, pluginId: string) => Promise<void>;
  onAddServer: () => void;
  onClose: () => void;
}) {
  const t = useTranslations("agent_canvas");
  const tGlobal = useTranslations("global");
  const [agentSlug, setAgentSlug] = useState(prefill.agentSlug ?? "");
  const [pluginId, setPluginId] = useState(prefill.pluginId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const agent = agents.find((entry) => entry.slug === agentSlug);
  const held = pluginId !== "" && holdsPlugin(agent, pluginId);
  const ready = agentSlug !== "" && pluginId !== "" && !held;

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    await onSubmit(agentSlug, pluginId).catch((cause: unknown) =>
      setError(errorText(cause)),
    );
    setBusy(false);
  }

  return (
    <Modal
      open
      width={520}
      onClose={busy ? undefined : onClose}
      title={t("system.title")}
      description={t("system.description")}
      footer={
        <>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {tGlobal("button.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!ready}
            loading={busy}
            onClick={() => void submit()}
          >
            {t("system.submit")}
          </Button>
        </>
      }
    >
      <Stack gap={16}>
        <Field label={t("node.agent")} required>
          <Select
            searchable
            value={agentSlug}
            disabled={busy}
            placeholder={
              agents.length === 0
                ? t("dialog.agent_none")
                : t("dialog.agent_placeholder")
            }
            options={agents.map((entry) => ({
              value: entry.slug,
              label: entry.name,
              text: entry.name,
              description: entry.slug,
            }))}
            onChange={setAgentSlug}
          />
        </Field>
        <Field
          label={t("system.system")}
          required
          error={held ? t("system.held") : undefined}
        >
          <Select
            searchable
            value={pluginId}
            disabled={busy}
            placeholder={
              plugins.length === 0 ? t("system.none") : t("system.placeholder")
            }
            options={plugins.map((plugin) => ({
              value: plugin.ref,
              label: plugin.name,
              text: plugin.name,
              description: holdsPlugin(agent, plugin.ref)
                ? t("system.held_option")
                : plugin.ref,
              disabled: holdsPlugin(agent, plugin.ref),
            }))}
            onChange={setPluginId}
          />
        </Field>
        {error && <ErrorBlock what={error} />}
        <div className="flex flex-col gap-8 border-t border-line pt-14">
          <span className="text-13 font-medium text-ink">
            {t("system.new_title")}
          </span>
          <Hint>{t("system.new_hint")}</Hint>
          <div className="flex flex-wrap items-center gap-16">
            <TextLink icon="plus" onClick={busy ? undefined : onAddServer}>
              {t("system.add_server")}
            </TextLink>
            <TextLink href="/capabilities/plugins" icon="arrow-right">
              {t("system.install_plugin")}
            </TextLink>
          </div>
        </div>
      </Stack>
    </Modal>
  );
}
