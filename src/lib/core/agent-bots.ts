import { ApiError, rscTimeoutSignal } from "./api";

/**
 * Typed client for an agent's own bots on channels other than Teams
 * (spec 2042 §5.3): `GET/PUT/DELETE /v1/admin/agents/:slug/bots`.
 *
 * The channel plugin declares what the administrator enters (a bot token, an app
 * id); the kernel hands it over once and never returns a credential. The
 * routing key and the bot's public name are all that comes back.
 *
 * `botApi` + `forwardCookieHeader` are inlined for the same reason as in
 * `channels.ts` (`_lib/api.ts` keeps them file-private).
 */

function botApi(path: string): string {
  if (typeof window !== "undefined") {
    return `/bot-api${path}`;
  }
  const base = process.env["MIDDLEWARE_URL"] ?? "http://localhost:3979";
  return `${base}/api${path}`;
}

async function forwardCookieHeader(): Promise<Record<string, string>> {
  if (typeof window !== "undefined") return {};
  try {
    const mod = await import("next/headers");
    const jar = await mod.cookies();
    const cookieHeader = jar
      .getAll()
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    return cookieHeader ? { cookie: cookieHeader } : {};
  } catch {
    return {};
  }
}

async function callJson<T>(
  path: string,
  init?: RequestInit & { method?: string },
): Promise<T> {
  const forwarded = await forwardCookieHeader();
  const res = await fetch(botApi(path), {
    ...init,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      ...forwarded,
      ...(init?.headers ?? {}),
    },
    signal:
      (init?.method ?? "GET") === "GET" ? rscTimeoutSignal(init) : init?.signal,
    cache: "no-store",
    credentials: "include",
  });
  const text = await res.text();
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `${init?.method ?? "GET"} ${path} failed: ${res.status}`,
      text,
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined as T;
  }
}

/** Per-locale text a channel plugin declares; `en` is always present. */
export type LocalizedText = Readonly<Record<string, string>> & {
  readonly en: string;
};

export interface BotFieldDto {
  readonly key: string;
  readonly label: LocalizedText;
  readonly help?: LocalizedText;
  readonly secret: boolean;
  readonly required?: boolean;
}

export const BOT_STATES = ["running", "stopped", "unknown"] as const;
export type BotState = (typeof BOT_STATES)[number];

export interface BotDto {
  readonly channelType: string;
  readonly channelKey: string;
  readonly externalRef: string | null;
  readonly displayName: string | null;
  readonly createdAt: string;
  readonly status: {
    readonly state: BotState;
    readonly detail?: string;
  };
}

export interface BotChannelDto {
  readonly channelType: string;
  readonly fields: readonly BotFieldDto[];
  readonly bot: BotDto | null;
}

export interface BotsDto {
  readonly agent: string;
  readonly channels: readonly BotChannelDto[];
}

/** Error codes the route answers with; anything else renders the fallback. */
export const BOT_ERROR_CODES = [
  "agent_bots_unavailable",
  "not_found",
  "invalid_channel_type",
  "channel_not_available",
  "invalid_input",
  "agent_has_bot",
  "invalid_credentials",
  "already_in_use",
  "bot_taken",
  "unreachable",
  "invalid_key",
  "bot_not_found",
] as const;
export type BotErrorCode = (typeof BOT_ERROR_CODES)[number];

const ERROR_CODE_SET: ReadonlySet<string> = new Set(BOT_ERROR_CODES);

export function parseBotErrorCode(err: unknown): BotErrorCode | null {
  if (!(err instanceof ApiError) || err.code === null) return null;
  return ERROR_CODE_SET.has(err.code) ? (err.code as BotErrorCode) : null;
}

/** The text for the active locale, else English. */
export function localizedText(text: LocalizedText, locale: string): string {
  const base = locale.split("-")[0] ?? locale;
  return text[locale] ?? text[base] ?? text.en;
}

function parseState(raw: unknown): BotState {
  return BOT_STATES.includes(raw as BotState) ? (raw as BotState) : "unknown";
}

/** Narrow at the boundary: a channel without a usable shape is dropped. */
export function normalizeBots(dto: BotsDto): BotsDto {
  const channels = Array.isArray(dto.channels) ? dto.channels : [];
  return {
    agent: dto.agent,
    channels: channels
      .filter((c: BotChannelDto) => typeof c?.channelType === "string")
      .map((c) => ({
        channelType: c.channelType,
        fields: Array.isArray(c.fields)
          ? c.fields.filter(
              (f: BotFieldDto) =>
                typeof f?.key === "string" && typeof f?.label?.en === "string",
            )
          : [],
        bot: c.bot
          ? {
              ...c.bot,
              status: {
                ...c.bot.status,
                state: parseState(c.bot.status?.state),
              },
            }
          : null,
      })),
  };
}

const base = (slug: string): string =>
  `/v1/admin/agents/${encodeURIComponent(slug)}/bots`;

export async function getAgentBots(slug: string): Promise<BotsDto> {
  return normalizeBots(await callJson<BotsDto>(base(slug)));
}

export async function setAgentBot(
  slug: string,
  channelType: string,
  credentials: Readonly<Record<string, string>>,
): Promise<{ ok: boolean; bot: BotDto }> {
  return callJson(`${base(slug)}/${encodeURIComponent(channelType)}`, {
    method: "PUT",
    body: JSON.stringify({ credentials }),
  });
}

export async function removeAgentBot(
  slug: string,
  channelType: string,
): Promise<{ ok: boolean; released: boolean }> {
  return callJson(`${base(slug)}/${encodeURIComponent(channelType)}`, {
    method: "DELETE",
  });
}
