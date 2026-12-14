"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ConfirmAction,
  DegradedSection,
  ErrorBlock,
  Field,
  Hint,
  Pane,
  Select,
  Stack,
  Status,
  Table,
  TableScroll,
  TableSkeletonRows,
  Td,
  TextInput,
  TextLink,
  Th,
} from "@/components/ui";
import {
  type AdminAgentDto,
  type DefaultAgentEntryDto,
  deleteDefaultAgentEntry,
  listDefaultAgentEntries,
} from "@/lib/core/agents";
import { useResource } from "@/lib/use-resource";

import type { BroadReachGuard } from "../shared/broad-reach";
import {
  defaultEntryRefusalOf,
  entryPerson,
  isInstanceEntry,
  putDefaultEntry,
  sortDefaultEntries,
  toUserPrincipal,
} from "./default-agents";

const ANY = "__any";
const OFF = "__off";

function EntryAgent({ entry }: { entry: DefaultAgentEntryDto }) {
  const t = useTranslations("agents_index");
  if (entry.off) return <Hint>{t("default_entry.off")}</Hint>;
  const unavailable =
    entry.agent_status !== null && entry.agent_status !== "enabled";
  return (
    <span className="inline-flex flex-wrap items-baseline gap-8">
      <span className="text-14 text-ink">
        {entry.agent_name ?? entry.agent_slug}
      </span>
      {unavailable && (
        <Status tone="warn">
          {t("default_entry.agent_status", {
            status: entry.agent_status === "deleted" ? "deleted" : "disabled",
          })}
        </Status>
      )}
    </span>
  );
}

/** #2055 / #2057: who reaches which agent when they address none. */
export function DefaultAgentsPane({
  agents,
  channelTypes,
  locked,
  guard,
}: {
  /** Enabled standard agents only: a moderator is never a default agent. */
  agents: readonly AdminAgentDto[];
  channelTypes: readonly string[];
  locked: boolean;
  guard: BroadReachGuard;
}) {
  const t = useTranslations("agents_index");
  const entries = useResource(() => listDefaultAgentEntries());
  const [who, setWho] = useState("");
  const [channel, setChannel] = useState(ANY);
  const [agent, setAgent] = useState(OFF);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(undefined);

  const refusal = defaultEntryRefusalOf(error);
  const disabled = busy || locked;

  async function save() {
    setBusy(true);
    setError(undefined);
    const agentSlug = agent === OFF ? null : agent;
    const name = agents.find((entry) => entry.slug === agentSlug)?.name ?? "";
    await guard(name, (confirm) =>
      putDefaultEntry(
        {
          principal: toUserPrincipal(who),
          channelType: channel === ANY ? null : channel,
          agentSlug,
        },
        confirm,
      ),
    )
      .then(() => entries.reload())
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  }

  if (entries.error !== undefined && !entries.data) {
    return (
      <DegradedSection
        title={t("default_entry.title")}
        reason={t("default_entry.load_error")}
        onRetry={() => void entries.reload()}
      />
    );
  }

  const everyone = t("default_entry.everyone");
  const everyChannel = t("default_entry.every_channel");

  return (
    <Pane
      flush
      title={t("default_entry.title")}
      description={t("default_entry.help")}
    >
      <TableScroll>
        <Table rowHeight={44}>
          <thead>
            <tr>
              <Th>{t("default_entry.col_who")}</Th>
              <Th className="w-200">{t("default_entry.col_channel")}</Th>
              <Th className="w-260">{t("default_entry.col_agent")}</Th>
              <Th className="w-140" />
            </tr>
          </thead>
          <tbody>
            {!entries.data && <TableSkeletonRows rows={2} columns={4} />}
            {sortDefaultEntries(entries.data ?? []).map((entry) => {
              const person = entryPerson(entry) ?? everyone;
              const where = entry.channel_type ?? everyChannel;
              return (
                <tr key={entry.id}>
                  <Td strong>{person}</Td>
                  <Td>{where}</Td>
                  <Td>
                    <EntryAgent entry={entry} />
                  </Td>
                  <Td>
                    {isInstanceEntry(entry) ? (
                      <Hint>{t("default_entry.instance_row")}</Hint>
                    ) : (
                      <ConfirmAction
                        level={1}
                        title={t("default_entry.remove_title", {
                          who: person,
                          channel: where,
                        })}
                        confirmLabel={t("default_entry.remove")}
                        onConfirm={() =>
                          deleteDefaultAgentEntry(entry.id).then(() =>
                            entries.reload(),
                          )
                        }
                        trigger={({ start }) => (
                          <TextLink disabled={disabled} onClick={start}>
                            {t("default_entry.remove")}
                          </TextLink>
                        )}
                      >
                        {t("default_entry.remove_body")}
                      </ConfirmAction>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </TableScroll>
      <div className="border-t border-line p-18">
        <Stack>
          <div className="flex min-w-0 flex-wrap items-end justify-start gap-10">
            <div className="min-w-200 flex-1">
              <Field label={t("default_entry.field_who")}>
                <TextInput
                  value={who}
                  maxLength={320}
                  placeholder={everyone}
                  disabled={disabled}
                  onChange={(event) => setWho(event.target.value)}
                />
              </Field>
            </div>
            <Field label={t("default_entry.field_channel")}>
              <Select
                className="w-180"
                value={channel}
                disabled={disabled}
                options={[
                  { value: ANY, label: everyChannel },
                  ...channelTypes.map((type) => ({
                    value: type,
                    label: type,
                    mono: true,
                  })),
                ]}
                onChange={setChannel}
              />
            </Field>
            <Field label={t("default_entry.field_agent")}>
              <Select
                className="w-240"
                value={agent}
                disabled={disabled}
                options={[
                  { value: OFF, label: t("default_entry.off") },
                  ...agents
                    .filter((entry) => entry.status === "enabled")
                    .map((entry) => ({
                      value: entry.slug,
                      label: entry.name,
                      description: entry.slug,
                    })),
                ]}
                onChange={setAgent}
              />
            </Field>
            <Button
              onClick={() => void save()}
              disabled={locked}
              loading={busy}
            >
              {t("default_entry.save")}
            </Button>
          </div>
          {error !== undefined && (
            <ErrorBlock
              error={error}
              what={refusal ? t(`default_entry.refusal.${refusal}`) : undefined}
            />
          )}
        </Stack>
      </div>
    </Pane>
  );
}
