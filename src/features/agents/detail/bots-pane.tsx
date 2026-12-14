"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useCallback, useState } from "react";

import {
  Button,
  Code,
  ConfirmAction,
  ErrorBlock,
  Field,
  Hint,
  InlineNotice,
  Pane,
  Row,
  SecretInput,
  SectionHeader,
  Skeleton,
  Stack,
  Status,
  TextInput,
} from "@/components/ui";
import {
  type BotChannelDto,
  getAgentBots,
  localizedText,
  parseBotErrorCode,
  removeAgentBot,
  setAgentBot,
} from "@/lib/core/agent-bots";
import { serverErrorMessage } from "@/lib/core/api-error-message";
import { useResource } from "@/lib/use-resource";

const STATE_TONE = { running: "ok", stopped: "warn", unknown: "rest" } as const;

function useBotErrorText() {
  const t = useTranslations("agent_detail");
  return useCallback(
    (error: unknown): string => {
      const code = parseBotErrorCode(error);
      if (code !== null) return t(`bot.error.${code}`);
      return t("bot.error.unknown", {
        detail:
          serverErrorMessage(error) ??
          (error instanceof Error ? error.message : String(error)),
      });
    },
    [t],
  );
}

function ChannelCard({
  slug,
  channel,
  onChanged,
}: {
  slug: string;
  channel: BotChannelDto;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations("agent_detail");
  const locale = useLocale();
  const format = useFormatter();
  const errorText = useBotErrorText();
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notReleased, setNotReleased] = useState(false);
  const name = t.has(`bot.channel.${channel.channelType}`)
    ? t(`bot.channel.${channel.channelType}`)
    : channel.channelType;
  const bot = channel.bot;
  const complete = channel.fields.every(
    (field) =>
      field.required === false || (values[field.key] ?? "").trim() !== "",
  );

  async function connect() {
    setBusy(true);
    setError(null);
    await setAgentBot(slug, channel.channelType, values)
      .then(async () => {
        // Secrets are write-only: the form is empty again after saving.
        setValues({});
        await onChanged();
      })
      .catch((cause: unknown) => setError(errorText(cause)));
    setBusy(false);
  }

  async function remove() {
    setError(null);
    const res = await removeAgentBot(slug, channel.channelType);
    setNotReleased(res.released === false);
    await onChanged();
  }

  return (
    <Pane
      title={name}
      pad={18}
      gap={12}
      actions={
        bot ? (
          <Status tone={STATE_TONE[bot.status.state]}>
            {t(`bot.state.${bot.status.state}`)}
          </Status>
        ) : (
          <Status tone="rest">{t("bot.shared_bot")}</Status>
        )
      }
    >
      <Stack>
        {bot ? (
          <>
            <span className="text-14 text-text">
              {t("bot.own_bot", {
                name: bot.externalRef ?? bot.displayName ?? bot.channelKey,
                since: format.dateTime(new Date(bot.createdAt), {
                  dateStyle: "medium",
                }),
              })}
            </span>
            <Hint>
              {t("bot.routing_key")} <Code size={12}>{bot.channelKey}</Code>
            </Hint>
            {channel.fields.length === 0 && (
              <InlineNotice tone="warn" title={t("bot.plugin_inactive")} />
            )}
            <Row>
              <ConfirmAction
                level={1}
                tone="warn"
                title={t("bot.remove_title", { channel: name })}
                confirmLabel={t("bot.remove")}
                onConfirm={remove}
                trigger={({ start, busy: removing }) => (
                  <Button size={32} loading={removing} onClick={start}>
                    {t("bot.remove")}
                  </Button>
                )}
              >
                {t("bot.remove_body")}
              </ConfirmAction>
            </Row>
          </>
        ) : (
          <>
            <Hint>{t("bot.shared_bot_hint")}</Hint>
            {channel.fields.map((field) => {
              const props = {
                mono: true,
                autoComplete: "off",
                disabled: busy,
                value: values[field.key] ?? "",
                onChange: (event: { target: { value: string } }) =>
                  setValues({ ...values, [field.key]: event.target.value }),
              };
              return (
                <Field
                  key={field.key}
                  label={localizedText(field.label, locale)}
                  required={field.required !== false}
                  hint={
                    field.help ? localizedText(field.help, locale) : undefined
                  }
                >
                  {field.secret ? (
                    <SecretInput {...props} />
                  ) : (
                    <TextInput {...props} />
                  )}
                </Field>
              );
            })}
            <Row>
              <Button
                variant="primary"
                disabled={!complete || channel.fields.length === 0}
                loading={busy}
                onClick={() => void connect()}
              >
                {t("bot.connect")}
              </Button>
            </Row>
          </>
        )}
        {error && <ErrorBlock what={error} />}
        {notReleased && (
          <InlineNotice
            tone="warn"
            title={t("bot.not_released", { channel: name })}
          />
        )}
      </Stack>
    </Pane>
  );
}

/**
 * Spec 2042 §5.3 — the agent's own bot on Telegram, Discord or Slack. The
 * fields come from the channel plugin; secrets are never returned.
 */
export function BotsPane({ slug }: { slug: string }) {
  const t = useTranslations("agent_detail");
  const errorText = useBotErrorText();
  const bots = useResource(() => getAgentBots(slug), [slug]);

  if (bots.error !== undefined && !bots.data) {
    return (
      <ErrorBlock
        title={t("bot.title")}
        what={errorText(bots.error)}
        error={bots.error}
        onRetry={() => void bots.reload()}
      />
    );
  }
  if (!bots.data) return <Skeleton height={200} />;
  const { channels } = bots.data;

  return (
    <Stack gap={16}>
      <SectionHeader title={t("bot.title")} description={t("bot.intro")} />
      {channels.length === 0 ? (
        <Pane pad={18}>
          <Hint>{t("bot.no_channels")}</Hint>
        </Pane>
      ) : (
        <div className="grid grid-cols-1 items-start gap-16 min-[1200px]:grid-cols-2">
          {channels.map((channel) => (
            <ChannelCard
              key={channel.channelType}
              slug={slug}
              channel={channel}
              onChanged={bots.reload}
            />
          ))}
        </div>
      )}
    </Stack>
  );
}
