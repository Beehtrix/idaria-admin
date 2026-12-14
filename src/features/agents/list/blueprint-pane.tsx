"use client";

import { useLocale, useTranslations } from "next-intl";

import {
  Button,
  Code,
  ConfirmAction,
  Hint,
  Menu,
  Pane,
  Stack,
  Status,
  Switch,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
} from "@/components/ui";
import { type AdminAgentDto, MODERATOR_BLUEPRINT } from "@/lib/core/agents";
import { blueprintText } from "@/lib/core/blueprints";

import type { BlueprintSection } from "./blueprint-sections";
import type { ModerationEngineLoad } from "./moderator-readiness";
import {
  ModerationEngineNotice,
  moderatorHref,
  ModeratorReadiness,
  useModerationEngine,
} from "./moderator-status";

export type PluginNavLink = { pluginId: string; href: string; label: string };

type RowCallbacks = {
  locked: boolean;
  onToggle: (agent: AdminAgentDto) => Promise<unknown>;
  onDelete: (agent: AdminAgentDto) => Promise<unknown>;
};

function AgentRow({
  agent,
  engine,
  deleteBody,
  locked,
  onToggle,
  onDelete,
}: RowCallbacks & {
  agent: AdminAgentDto;
  /** Only for moderators: the readiness column. */
  engine: ModerationEngineLoad | null;
  deleteBody: string;
}) {
  const t = useTranslations("agents_index");
  const enabled = agent.status === "enabled";
  return (
    <tr className={enabled ? undefined : "opacity-[.55]"}>
      <Td strong>
        <Stack gap={2}>
          <span className="text-14 font-medium text-ink">{agent.name}</span>
          <Code size={12} color="meta">
            {agent.slug}
          </Code>
        </Stack>
      </Td>
      <Td>
        <Stack gap={2}>
          <Status tone={enabled ? "ok" : "rest"}>
            {t(enabled ? "blueprint.enabled" : "blueprint.disabled")}
          </Status>
          <Hint>
            {t(
              agent.active
                ? "blueprint.runtime_active"
                : "blueprint.runtime_inactive",
            )}
          </Hint>
        </Stack>
      </Td>
      {engine && (
        <Td>
          <ModeratorReadiness agent={agent} engine={engine} />
        </Td>
      )}
      <Td>
        <div className="flex min-w-0 items-center justify-start gap-8">
          <Switch
            checked={enabled}
            disabled={locked}
            aria-label={t("blueprint.toggle", { slug: agent.slug })}
            onChange={() => void onToggle(agent)}
          />
          <ConfirmAction
            level={2}
            tone="warn"
            title={t("blueprint.delete_title", { slug: agent.slug })}
            confirmLabel={t("blueprint.delete")}
            acknowledgeLabel={t("blueprint.delete_acknowledge")}
            onConfirm={() => onDelete(agent)}
            trigger={({ start }) => (
              <Menu
                label={t("blueprint.actions", { slug: agent.slug })}
                items={[
                  {
                    label: t("blueprint.open"),
                    href: moderatorHref(agent.slug),
                  },
                  {
                    label: t("blueprint.delete"),
                    danger: true,
                    disabled: locked,
                    onSelect: start,
                  },
                ]}
              />
            )}
          >
            {deleteBody}
          </ConfirmAction>
        </div>
      </Td>
    </tr>
  );
}

function AgentsTable({
  agents,
  engine,
  empty,
  deleteBody,
  ...callbacks
}: RowCallbacks & {
  agents: readonly AdminAgentDto[];
  engine: ModerationEngineLoad | null;
  empty: string;
  deleteBody: string;
}) {
  const t = useTranslations("agents_index");
  if (agents.length === 0) {
    return (
      <div className="p-18">
        <Hint>{empty}</Hint>
      </div>
    );
  }
  return (
    <TableScroll>
      <Table rowHeight={52}>
        <thead>
          <tr>
            <Th>{t("blueprint.col_agent")}</Th>
            <Th className="w-170">{t("blueprint.col_status")}</Th>
            {engine && <Th>{t("blueprint.col_readiness")}</Th>}
            <Th className="w-96" />
          </tr>
        </thead>
        <tbody>
          {agents.map((agent) => (
            <AgentRow
              key={agent.id}
              agent={agent}
              engine={engine}
              deleteBody={deleteBody}
              {...callbacks}
            />
          ))}
        </tbody>
      </Table>
    </TableScroll>
  );
}

/**
 * #2066: moderators beside the standard agents. A moderator gets no
 * plugins, bindings or memory (the kernel refuses them), so its row has
 * none of those columns and the pane says why in one line.
 */
function ModeratorsPane({
  section,
  pluginNav,
  onCreate,
  ...callbacks
}: RowCallbacks & {
  section: BlueprintSection;
  pluginNav: readonly PluginNavLink[];
  onCreate: () => void;
}) {
  const t = useTranslations("agents_index");
  const engine = useModerationEngine();
  const view =
    engine.phase === "loaded" && engine.status.state === "ready"
      ? pluginNav.find(
          (entry) =>
            engine.status.state === "ready" &&
            entry.pluginId === engine.status.pluginId,
        )
      : undefined;

  return (
    <Pane
      flush
      title={t("moderator.title", { count: section.agents.length })}
      description={t("moderator.intro")}
      actions={
        <Button
          size={32}
          icon="plus"
          disabled={callbacks.locked}
          onClick={onCreate}
        >
          {t("moderator.create")}
        </Button>
      }
    >
      <div className="flex flex-col gap-10 px-18 pt-14 empty:hidden">
        <ModerationEngineNotice engine={engine} />
        {view && (
          <TextLink href={view.href} icon="arrow-right">
            {t("moderator.view_link", { label: view.label })}
          </TextLink>
        )}
      </div>
      <AgentsTable
        agents={section.agents}
        engine={engine}
        empty={t("moderator.empty")}
        deleteBody={t("moderator.delete_body")}
        {...callbacks}
      />
      <div className="border-t border-line px-18 py-12">
        <Hint>{t("moderator.omitted")}</Hint>
      </div>
    </Pane>
  );
}

/**
 * #2088: one pane per blueprint. Name and description come from the
 * descriptor its plugin registered. An blueprint nobody delivers any more
 * keeps its pane, without create.
 */
export function BlueprintPane({
  section,
  pluginNav,
  onCreate,
  ...callbacks
}: RowCallbacks & {
  section: BlueprintSection;
  pluginNav: readonly PluginNavLink[];
  onCreate: (blueprintId: string, name: string) => void;
}) {
  const t = useTranslations("agents_index");
  const locale = useLocale();
  const { blueprint, id } = section;
  const name = blueprintText(blueprint?.label, locale) ?? id;

  if (id === MODERATOR_BLUEPRINT) {
    return (
      <ModeratorsPane
        section={section}
        pluginNav={pluginNav}
        onCreate={() => onCreate(id, name)}
        {...callbacks}
      />
    );
  }

  const heading = blueprintText(blueprint?.label_plural, locale) ?? name;
  const description = blueprintText(blueprint?.description, locale);
  const source = blueprint
    ? blueprint.plugin
      ? t("blueprint.delivered_by", { plugin: blueprint.plugin.id })
      : t("blueprint.delivered_by_kernel")
    : t("blueprint.not_delivered", { id });

  return (
    <Pane
      flush
      title={`${heading} (${section.agents.length})`}
      description={[description, source].filter(Boolean).join(" ")}
      actions={
        blueprint && (
          <Button
            size={32}
            icon="plus"
            disabled={callbacks.locked}
            onClick={() => onCreate(id, name)}
          >
            {t("blueprint.create", { name })}
          </Button>
        )
      }
    >
      <AgentsTable
        agents={section.agents}
        engine={null}
        empty={t("blueprint.empty", { name })}
        deleteBody={t("blueprint.delete_body")}
        {...callbacks}
      />
    </Pane>
  );
}
