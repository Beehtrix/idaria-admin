"use client";

import { useTranslations } from "next-intl";

import { Code, ConfirmAction, Hint, Menu, Switch } from "@/components/ui";
import {
  type AdminAgentDto,
  type AgentChangeResult,
  drainAgentSessions,
  isModelRef,
  killAgentSessions,
} from "@/lib/core/agents";

import { fallbackRefOf, refLabel } from "../shared/agent-format";

export function ModelCell({ agent }: { agent: AdminAgentDto }) {
  const t = useTranslations("agents");
  const policy = agent.model_policy;
  const fallback = fallbackRefOf(policy);
  return (
    <span className="text-13">
      {policy && isModelRef(policy.primary) ? (
        <Code size={12} color="text">
          {refLabel(policy.primary)}
        </Code>
      ) : agent.effective_model ? (
        t("table.model_auto_resolved", { model: agent.effective_model })
      ) : (
        t("table.model_auto")
      )}
      {fallback && (
        <>
          <br />
          <Hint>
            {t("table.model_fallback", {
              model: fallback === "auto" ? t("table.model_auto") : fallback,
            })}
          </Hint>
        </>
      )}
    </span>
  );
}

export function RowActions({
  agent,
  locked,
  run,
  reload,
  onToggle,
  onDelete,
}: {
  agent: AdminAgentDto;
  locked: boolean;
  run: (op: () => Promise<unknown>) => Promise<boolean>;
  reload: () => Promise<void>;
  onToggle: (agent: AdminAgentDto) => Promise<AgentChangeResult>;
  /** Rejects on failure: the dialog keeps the error. */
  onDelete: (agent: AdminAgentDto) => Promise<AgentChangeResult>;
}) {
  const t = useTranslations("agents");
  const enabled = agent.status === "enabled";

  return (
    <div className="flex min-w-0 items-center justify-start gap-8">
      <Switch
        checked={enabled}
        disabled={locked}
        aria-label={t("table.toggle", { slug: agent.slug })}
        onChange={() => void run(() => onToggle(agent))}
      />
      <ConfirmAction
        level={2}
        tone="down"
        title={t("kill.title", { slug: agent.slug })}
        confirmLabel={t("button.kill")}
        acknowledgeLabel={t("kill.acknowledge")}
        onConfirm={() => killAgentSessions(agent.slug).then(() => reload())}
        trigger={({ start: startKill }) => (
          <ConfirmAction
            level={3}
            tone="down"
            title={t("delete.title", { slug: agent.slug })}
            confirmLabel={t("button.delete")}
            acknowledgeLabel={t("delete.acknowledge")}
            typeValue={agent.slug}
            typeLabel={t("delete.type_label", { slug: agent.slug })}
            onConfirm={() => onDelete(agent)}
            trigger={({ start: startDelete }) => (
              <Menu
                label={t("table.actions", { slug: agent.slug })}
                items={[
                  {
                    label: t("button.open_details"),
                    href: `/agents/all/${encodeURIComponent(agent.slug)}`,
                  },
                  {
                    label: t("button.drain"),
                    disabled: locked,
                    onSelect: () =>
                      void run(() => drainAgentSessions(agent.slug)),
                  },
                  {
                    label: t("button.kill"),
                    danger: true,
                    disabled: locked,
                    onSelect: startKill,
                  },
                  {
                    label: t("button.delete"),
                    danger: true,
                    disabled: locked,
                    onSelect: startDelete,
                  },
                ]}
              />
            )}
          >
            {t("delete.body")}
          </ConfirmAction>
        )}
      >
        {t("kill.body")}
      </ConfirmAction>
    </div>
  );
}
