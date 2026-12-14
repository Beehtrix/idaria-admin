"use client";

import { useTranslations } from "next-intl";

import {
  Button,
  Code,
  ConfirmAction,
  Hint,
  Pane,
  Stack,
  TextLink,
} from "@/components/ui";
import {
  type AdminAgentDto,
  drainAgentSessions,
  isSeededAgentDescription,
  killAgentSessions,
} from "@/lib/core/agents";

import { ChannelBindings } from "./channel-bindings";

export function AgentAdvanced({
  agent,
  channelTypes,
  locked,
  run,
  reload,
}: {
  agent: AdminAgentDto;
  channelTypes: readonly string[];
  locked: boolean;
  run: (op: () => Promise<unknown>) => Promise<boolean>;
  reload: () => Promise<void>;
}) {
  const t = useTranslations("agents");
  const description = isSeededAgentDescription(agent.description)
    ? t("overview.seeded_description")
    : agent.description;

  return (
    <Pane
      title={t("advanced.title", { slug: agent.slug })}
      actions={
        <TextLink
          href={`/agents/all/${encodeURIComponent(agent.slug)}`}
          icon="arrow-right"
        >
          {t("button.open_details")}
        </TextLink>
      }
      pad={20}
      gap={16}
    >
      <Stack gap={16}>
        <Hint>
          {[
            description,
            t("header.privacy_full", { profile: agent.privacy_profile }),
          ]
            .filter(Boolean)
            .join(" · ")}
        </Hint>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-32">
          <ChannelBindings
            key={JSON.stringify(agent.bindings)}
            slug={agent.slug}
            bindings={agent.bindings}
            channelTypes={channelTypes}
            locked={locked}
            onSaved={reload}
          />
          <Stack>
            <span className="text-13 font-medium text-meta">
              {t("advanced.sessions")}
            </span>
            <div className="flex min-w-0 items-center justify-start gap-10">
              <Button
                size={32}
                disabled={locked}
                onClick={() => void run(() => drainAgentSessions(agent.slug))}
              >
                {t("button.drain")}
              </Button>
              <Hint>{t("advanced.drain_hint")}</Hint>
            </div>
            <div className="flex min-w-0 items-center justify-start gap-10">
              <ConfirmAction
                level={2}
                tone="down"
                title={t("kill.title", { slug: agent.slug })}
                confirmLabel={t("button.kill")}
                acknowledgeLabel={t("kill.acknowledge")}
                onConfirm={() =>
                  killAgentSessions(agent.slug).then(() => reload())
                }
                trigger={({ start, busy }) => (
                  <Button
                    size={32}
                    variant="danger"
                    disabled={locked}
                    loading={busy}
                    onClick={start}
                  >
                    {t("button.kill")}
                  </Button>
                )}
              >
                {t("kill.body")}
              </ConfirmAction>
              <Hint>{t("advanced.kill_hint")}</Hint>
            </div>
            <span className="text-13 font-medium text-meta">
              {t("advanced.memory_scopes")}
            </span>
            {agent.memory_scope.length > 0 ? (
              <div className="flex flex-wrap gap-8">
                {agent.memory_scope.map((scope) => (
                  <Code key={scope} size={13}>
                    {scope}
                  </Code>
                ))}
              </div>
            ) : (
              <Hint>{t("advanced.memory_scope_empty")}</Hint>
            )}
          </Stack>
        </div>
      </Stack>
    </Pane>
  );
}
