"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import {
  Button,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  Pane,
  Select,
  Stack,
  TextInput,
} from "@/components/ui";
import {
  type AdminAgentDto,
  resolveAgentForChannel,
  type ResolveChannelResponse,
  setInstanceDefaultAgent,
} from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

import type { BroadReachGuard } from "../shared/broad-reach";
import { defaultEntryRefusalOf } from "./default-agents";

const HTTP_CONFLICT = 409;

const NONE = "__none";

export function StandardPane({
  agents,
  defaultSlug,
  locked,
  run,
  guard,
}: {
  agents: readonly AdminAgentDto[];
  defaultSlug: string | null;
  locked: boolean;
  run: (
    op: () => Promise<unknown>,
    whatOf?: (cause: unknown) => string | undefined,
  ) => Promise<boolean>;
  guard: BroadReachGuard;
}) {
  const t = useTranslations("agents");
  const ti = useTranslations("agents_index");

  /** The instance entry's 409: a named refusal, or the general sentence. */
  function refusalText(cause: unknown): string | undefined {
    const code = defaultEntryRefusalOf(cause);
    if (code) return ti(`default_entry.refusal.${code}`);
    return cause instanceof ApiError && cause.status === HTTP_CONFLICT
      ? ti("default_entry.instance_refused")
      : undefined;
  }

  function choose(value: string) {
    const slug = value === NONE ? null : value;
    const name = agents.find((agent) => agent.slug === slug)?.name ?? "";
    void run(
      () =>
        guard(name, (confirm) =>
          setInstanceDefaultAgent(slug, { confirmBroadReach: confirm }),
        ),
      refusalText,
    );
  }

  const options = useMemo(
    () => [
      { value: NONE, label: t("standard.none") },
      ...agents
        .filter((agent) => agent.status === "enabled")
        .map((agent) => ({
          value: agent.slug,
          label: `${agent.slug} · ${agent.name}`,
        })),
    ],
    [agents, t],
  );

  return (
    <Pane title={t("standard.title")} pad={18} gap={12}>
      <Field label={t("standard.label")} hint={t("standard.hint")}>
        <Select
          value={defaultSlug ?? NONE}
          options={options}
          disabled={locked}
          onChange={choose}
        />
      </Field>
    </Pane>
  );
}

function BeamMark() {
  return (
    <svg
      aria-hidden="true"
      width="44"
      height="10"
      viewBox="0 0 44 10"
      className="block shrink-0"
    >
      <defs>
        <linearGradient
          id="routing-beam"
          x1="0"
          y1="0"
          x2="40"
          y2="0"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="var(--ink)" stopOpacity="0" />
          <stop offset="1" stopColor="var(--ink)" />
        </linearGradient>
      </defs>
      <rect x="0" y="4.4" width="40" height="1.2" fill="url(#routing-beam)" />
      <circle cx="40" cy="5" r="2.6" fill="var(--ink)" />
    </svg>
  );
}

export function RoutingTestPane({
  channelTypes,
  locked,
}: {
  channelTypes: readonly string[];
  locked: boolean;
}) {
  const t = useTranslations("agents");
  const ti = useTranslations("agents_index");
  const [type, setType] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ResolveChannelResponse | null>(null);
  const [error, setError] = useState<unknown>(undefined);

  const channelType = type || channelTypes[0] || "";
  const ready = channelType.trim().length > 0 && key.trim().length > 0;

  async function resolve() {
    setBusy(true);
    setError(undefined);
    setResult(null);
    await resolveAgentForChannel(channelType.trim(), key.trim())
      .then((response) => setResult(response))
      .catch((cause: unknown) => setError(cause));
    setBusy(false);
  }

  return (
    <Pane
      title={t("routing.title")}
      description={t("routing.description")}
      pad={18}
      gap={12}
    >
      <Stack>
        <div className="flex min-w-0 flex-wrap items-end justify-start gap-10">
          <Field label={t("routing.channel_type")}>
            {channelTypes.length > 0 ? (
              <Select
                className="w-160"
                value={channelType}
                options={channelTypes.map((value) => ({
                  value,
                  label: value,
                }))}
                onChange={setType}
              />
            ) : (
              <TextInput
                mono
                className="w-160"
                maxLength={64}
                value={type}
                onChange={(event) => setType(event.target.value)}
              />
            )}
          </Field>
          <div className="min-w-200 flex-1">
            <Field label={t("routing.channel_key")}>
              <TextInput
                mono
                maxLength={500}
                value={key}
                onChange={(event) => setKey(event.target.value)}
              />
            </Field>
          </div>
          <Button
            onClick={() => void resolve()}
            disabled={!ready || locked}
            loading={busy}
          >
            {t("routing.check")}
          </Button>
        </div>
        {result &&
          (result.matched ? (
            <div className="flex items-center gap-10 rounded-control bg-surface px-12 py-10">
              <BeamMark />
              <span className="text-14 text-ink">{result.matched.slug}</span>
              <span className="text-13 text-meta">
                {t(`routing.via.${result.via}`)}
              </span>
            </div>
          ) : (
            <InlineNotice tone="warn" title={t("routing.no_match")}>
              {result.notice?.text && (
                // The system notice as the sender would get it, untranslated.
                <Stack gap={2}>
                  <Hint>{ti("routing.notice_label")}</Hint>
                  <span>{result.notice.text}</span>
                </Stack>
              )}
            </InlineNotice>
          ))}
        {error !== undefined && <ErrorBlock error={error} />}
      </Stack>
    </Pane>
  );
}
