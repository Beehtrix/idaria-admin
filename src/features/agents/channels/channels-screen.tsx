"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  Code,
  ErrorBlock,
  Hint,
  InlineNotice,
  Mono,
  Page,
  PageHeader,
  Pane,
  SearchInput,
  Select,
  Skeleton,
  Stack,
  Status,
  Table,
  TableScroll,
  Td,
  TextLink,
  Th,
  Tr,
} from "@/components/ui";
import { isModeratorAgent } from "@/lib/core/agents";
import {
  type AdminChannelDto,
  type ChannelsListDto,
  clearChannelBinding,
  listAdminChannels,
  setChannelBinding,
} from "@/lib/core/channels";
import {
  deviatingChannels,
  type DisclosureHealthDto,
  type DisclosureLevel,
  frequencyDeviates,
  shouldShowDisclosureNotice,
} from "@/lib/core/disclosure";
import { runtimeUnavailableCause } from "@/lib/core/runtime-readiness";
import { useResource } from "@/lib/use-resource";

import { useErrorText } from "../shared/use-error-text";
import { isQuietChat, isStaleBinding } from "./chat-state";

const DEFAULT_TARGET = "__default";
/** Select value of a binding to an agent that can no longer answer. */
const UNAVAILABLE_TARGET = "__unavailable";
const NAMED_MEMBERS = 3;

function humanType(type: string) {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

function DisclosureNotice({ posture }: { posture: DisclosureHealthDto }) {
  const t = useTranslations("channels");
  const [open, setOpen] = useState(false);
  const levels = deviatingChannels(posture);
  const lines = levels.map(
    ([channel, level]) =>
      `${humanType(channel)} ${t(`routing.disclosure.uses.${level}`)}.`,
  );

  return (
    <InlineNotice
      tone="info"
      title={t("routing.disclosure.heading")}
      actions={
        <TextLink icon="arrow-right" onClick={() => setOpen((value) => !value)}>
          {t("page.disclosure_details")}
        </TextLink>
      }
    >
      <Stack gap={6}>
        {frequencyDeviates(posture) && posture.frequency && (
          <span>
            {t("routing.disclosure.frequency", {
              frequency: t(
                `routing.disclosure.frequency_value.${posture.frequency}`,
              ),
            })}
          </span>
        )}
        <span>
          {lines.join(" ")} {t("routing.disclosure.note")}
        </span>
        {open && posture.inertOverrides.length > 0 && (
          <Hint>
            {t("routing.disclosure.inert", {
              channels: posture.inertOverrides.join(", "),
            })}
          </Hint>
        )}
        {open &&
          posture.warnings.map((warning) => (
            <Hint key={warning}>{warning}</Hint>
          ))}
      </Stack>
    </InlineNotice>
  );
}

function memberLine(channel: AdminChannelDto): string {
  const names = channel.members ?? [];
  const total = channel.member_count ?? names.length;
  if (names.length === 0) return total > 0 ? String(total) : "–";
  const shown = names.slice(0, NAMED_MEMBERS).join(", ");
  const more = total - Math.min(names.length, NAMED_MEMBERS);
  return `${shown}${more > 0 ? ` +${more}` : ""} · ${total}`;
}

function ChannelRow({
  channel,
  data,
  busy,
  onBind,
  onClear,
}: {
  channel: AdminChannelDto;
  data: ChannelsListDto;
  busy: boolean;
  onBind: (agentSlug: string | null) => void;
  onClear: () => void;
}) {
  const t = useTranslations("channels");
  const fallback = data.instance_default_slug;
  const unavailable =
    channel.bound_agent_status === "disabled" ||
    channel.bound_agent_status === "deleted";
  const unavailableName =
    channel.bound_agent_name ?? channel.bound_agent_slug ?? "–";
  const stale = isStaleBinding(channel, data);
  return (
    <Tr muted={stale}>
      <Td strong>
        <div className="flex flex-col gap-2" title={channel.hint}>
          <span className="text-14 font-medium text-ink">{channel.label}</span>
          <Code size={12} color="meta">
            {channel.channel_key}
          </Code>
        </div>
      </Td>
      <Td>
        <span className="text-13">{memberLine(channel)}</span>
      </Td>
      <Td>
        <Mono size={13} color="text">
          {channel.channel_type}
        </Mono>
      </Td>
      <Td>
        {stale ? (
          <>
            <Status tone="warn">{t("routing.stale_badge")}</Status>
            <div className="mt-4">
              <TextLink disabled={busy} onClick={onClear}>
                {t("page.clear_binding")}
              </TextLink>
            </div>
          </>
        ) : (
          <Stack gap={4}>
            <Select
              className="w-210"
              aria-label={t("table.agent")}
              disabled={busy}
              value={
                unavailable
                  ? UNAVAILABLE_TARGET
                  : (channel.bound_agent_slug ?? DEFAULT_TARGET)
              }
              options={[
                {
                  value: DEFAULT_TARGET,
                  label: fallback
                    ? t("page.default_with", { slug: fallback })
                    : t("page.default_none"),
                },
                // #1880: a binding to a disabled or deleted agent stays that
                // agent's binding; show it instead of the first option.
                ...(unavailable
                  ? [
                      {
                        value: UNAVAILABLE_TARGET,
                        label: unavailableName,
                        disabled: true,
                      },
                    ]
                  : []),
                // #2066: a moderator is never routed to.
                ...data.agents
                  .filter((agent) => !isModeratorAgent(agent))
                  .map((agent) => ({
                    value: agent.slug,
                    label: agent.slug,
                    description: agent.name,
                  })),
              ]}
              onChange={(value) => {
                if (value === UNAVAILABLE_TARGET) return;
                onBind(value === DEFAULT_TARGET ? null : value);
              }}
            />
            {isQuietChat(channel, data) && (
              <Status tone="rest" size={12}>
                {t("routing.quiet_note")}
              </Status>
            )}
            {unavailable && (
              <Status tone="warn" size={12}>
                {t("routing.bound_unavailable", {
                  name: unavailableName,
                  status:
                    channel.bound_agent_status === "deleted"
                      ? "deleted"
                      : "disabled",
                })}
              </Status>
            )}
          </Stack>
        )}
      </Td>
    </Tr>
  );
}

export function ChannelsScreen({
  posture,
}: {
  posture: DisclosureHealthDto | null;
}) {
  const t = useTranslations("channels");
  const errorText = useErrorText("error", "channels");
  const channels = useResource(() => listAdminChannels());
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [writeError, setWriteError] = useState<string | null>(null);

  const data = channels.data;
  const fallback = data?.instance_default_slug ?? null;

  const groups = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const grouped = new Map<string, AdminChannelDto[]>();
    for (const channel of data?.channels ?? []) {
      const haystack =
        `${channel.label} ${channel.channel_key} ${channel.channel_type}`.toLowerCase();
      if (needle && !haystack.includes(needle)) continue;
      grouped.set(channel.channel_type, [
        ...(grouped.get(channel.channel_type) ?? []),
        channel,
      ]);
    }
    return [...grouped.entries()];
  }, [data, query]);

  async function run(op: () => Promise<void>) {
    setBusy(true);
    setWriteError(null);
    await op()
      .then(() => channels.reload())
      .catch((cause: unknown) => setWriteError(errorText(cause)));
    setBusy(false);
  }

  const awaitingRuntime =
    channels.error !== undefined &&
    runtimeUnavailableCause(channels.error) !== null;
  const known = new Set((data?.channels ?? []).map((c) => c.channel_type));
  const withoutKeys = (data?.directory_types ?? []).filter(
    (type) => !known.has(type),
  );
  const levels: Record<string, DisclosureLevel> = posture?.channels ?? {};

  const description =
    t("page.description") +
    " " +
    (data
      ? t("page.fallback_line", {
          fallback: fallback ?? t("routing.fallback_hint_none"),
        })
      : "");

  const staleCount =
    data?.channels.filter((c) => isStaleBinding(c, data)).length ?? 0;
  const situation =
    data && channels.error === undefined
      ? {
          context: t("situation.count", {
            count: data.channels.length,
            bound: data.channels.filter(
              (c) => !isStaleBinding(c, data) && c.bound_agent_slug !== null,
            ).length,
          }),
          attention:
            staleCount > 0
              ? t("situation.stale", { count: staleCount })
              : undefined,
        }
      : undefined;

  return (
    <Page>
      <PageHeader
        title={t("page.title")}
        breadcrumbs={[
          { label: t("page.agents") },
          { label: t("page.title"), href: "/agents/channels" },
        ]}
        situation={situation}
        description={description}
        actions={
          <SearchInput
            className="w-280"
            label={t("page.search")}
            placeholder={t("page.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        }
      />
      {posture && shouldShowDisclosureNotice(posture) && (
        <DisclosureNotice posture={posture} />
      )}
      {writeError && <ErrorBlock what={writeError} />}
      {awaitingRuntime ? (
        <InlineNotice tone="info" title={t("routing.awaiting_runtime")} />
      ) : channels.error !== undefined && !data ? (
        <ErrorBlock
          title={t("routing.load_error")}
          error={channels.error}
          onRetry={() => void channels.reload()}
        />
      ) : !data ? (
        <Skeleton height={260} />
      ) : data.channels.length === 0 ? (
        <Pane pad={20} gap={8}>
          <Stack gap={8}>
            <span className="text-15 text-ink">
              {t("routing.empty_heading")}
            </span>
            <Hint>{t("routing.empty_explain")}</Hint>
          </Stack>
        </Pane>
      ) : groups.length === 0 ? (
        <Hint>{t("page.no_match", { query })}</Hint>
      ) : (
        groups.map(([type, rows]) => (
          <Pane
            key={type}
            flush
            title={humanType(type)}
            description={[
              t("page.channel_count", { count: rows.length }),
              levels[type] && levels[type] !== "standard"
                ? t(`page.marking.${levels[type]}`)
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          >
            <TableScroll>
              <Table rowHeight={44}>
                <thead>
                  <tr>
                    <Th>{t("table.channel")}</Th>
                    <Th className="w-220">{t("table.members")}</Th>
                    <Th className="w-140">{t("table.origin")}</Th>
                    <Th className="w-230">{t("table.agent")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((channel) => (
                    <ChannelRow
                      key={`${channel.channel_type}:${channel.channel_key}`}
                      channel={channel}
                      data={data}
                      busy={busy}
                      onBind={(agentSlug) =>
                        void run(() =>
                          setChannelBinding(
                            channel.channel_type,
                            channel.channel_key,
                            agentSlug,
                          ),
                        )
                      }
                      onClear={() =>
                        void run(() =>
                          clearChannelBinding(
                            channel.channel_type,
                            channel.channel_key,
                          ),
                        )
                      }
                    />
                  ))}
                </tbody>
              </Table>
            </TableScroll>
          </Pane>
        ))
      )}
      {withoutKeys.length > 0 && (
        <Hint>
          {t("page.registered_without_keys")}{" "}
          {withoutKeys.map((type, index) => (
            <span key={type}>
              {index > 0 && ", "}
              <Mono size={13} color="text">
                {type}
              </Mono>
            </span>
          ))}
        </Hint>
      )}
    </Page>
  );
}
