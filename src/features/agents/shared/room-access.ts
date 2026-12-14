import { callJson } from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

/**
 * ADR 0389 (core): inviting an agent into a room, or binding a chat
 * to it, gives the people on that room's roster the agent there. This file
 * reads what the kernel reports about that and words nothing itself.
 */

/** What an invitation or a binding came to. */
export const ROOM_ACCESS_OUTCOMES = [
  "granted",
  "inviter_unknown",
  "inviter_not_available",
  "roster_unavailable",
] as const;
export type RoomAccessOutcome = (typeof ROOM_ACCESS_OUTCOMES)[number];

export type RoomAccessSource = "invitation" | "binding";
export type RoomAccessHow = "invited" | "joined" | "admin" | "bound";

/** Why a person on the roster was not covered. */
export type UncoveredReason = "no_email" | "joined_later" | "other";

export type UncoveredPerson = {
  /** `user:<e-mail>`; `null` when the roster named none. */
  principal: string | null;
  /** The name the roster showed. */
  name: string | null;
  reason: UncoveredReason;
};

export type CoveredPerson = {
  principal: string;
  /** The person who gave it; `null` when an administrator did (`admin`). */
  givenBy: string | null;
  admin: string | null;
  how: RoomAccessHow;
  source: RoomAccessSource;
  /** `false`: the giver may no longer use the agent, the access rests. */
  giverHolds: boolean;
};

export type LastInvitation = {
  outcome: RoomAccessOutcome;
  detail: string | null;
  coveredCount: number;
  notCoveredCount: number;
  notCovered: UncoveredPerson[];
  at: string | null;
};

export type RoomAccessRoom = {
  channelType: string;
  chatId: string;
  scopeId: string | null;
  /** The agent's own bot is in the room. */
  botPresent: boolean;
  sources: RoomAccessSource[];
  addedBy: string | null;
  lastInvitation: LastInvitation | null;
  covered: CoveredPerson[];
};

type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;
const num = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;
const list = (value: unknown): Raw[] =>
  Array.isArray(value) ? value.filter(isRecord) : [];

function outcomeOf(value: unknown): RoomAccessOutcome | null {
  return ROOM_ACCESS_OUTCOMES.find((known) => known === value) ?? null;
}

function parseUncovered(raw: Raw): UncoveredPerson {
  const reason = raw["reason"];
  return {
    principal: str(raw["principal"]),
    name: str(raw["name"]),
    reason:
      reason === "no_email" || reason === "joined_later" ? reason : "other",
  };
}

const HOWS: readonly RoomAccessHow[] = ["invited", "joined", "admin", "bound"];

function parseCovered(raw: Raw): CoveredPerson | null {
  const principal = str(raw["principal"]);
  const how = HOWS.find((known) => known === raw["how"]);
  if (!principal || !how) return null;
  return {
    principal,
    givenBy: str(raw["given_by"]),
    admin: str(raw["admin"]),
    how,
    source: how === "bound" ? "binding" : "invitation",
    // Not stated is not resting: the kernel reports `true` when it cannot tell.
    giverHolds: raw["giver_holds"] !== false,
  };
}

function parseInvitation(raw: unknown): LastInvitation | null {
  if (!isRecord(raw)) return null;
  const outcome = outcomeOf(raw["outcome"]);
  if (!outcome) return null;
  return {
    outcome,
    detail: str(raw["detail"]),
    coveredCount: num(raw["covered_count"]),
    notCoveredCount: num(raw["not_covered_count"]),
    notCovered: list(raw["not_covered"]).map(parseUncovered),
    at: str(raw["at"]),
  };
}

function parseRoom(raw: Raw): RoomAccessRoom | null {
  const channelType = str(raw["channel_type"]);
  const chatId = str(raw["chat_id"]);
  if (!channelType || !chatId) return null;
  const covered = list(raw["covered"]).flatMap(
    (row) => parseCovered(row) ?? [],
  );
  const sources = Array.isArray(raw["sources"])
    ? raw["sources"].filter(
        (source): source is RoomAccessSource =>
          source === "invitation" || source === "binding",
      )
    : [...new Set(covered.map((person) => person.source))];
  return {
    channelType,
    chatId,
    scopeId: str(raw["scope_id"]),
    botPresent: raw["bot_present"] === true,
    sources,
    addedBy: str(raw["added_by"]),
    lastInvitation: parseInvitation(raw["last_invitation"]),
    covered,
  };
}

/** The kernel's list, tolerant of missing or unknown fields. */
export function parseRoomAccess(body: unknown): RoomAccessRoom[] {
  if (!isRecord(body)) return [];
  return list(body["rooms"]).flatMap((room) => parseRoom(room) ?? []);
}

const roomPath = (slug: string) =>
  `/v1/admin/agents/${encodeURIComponent(slug)}/room-access`;

const placePath = (slug: string, channelType: string, chatId: string) =>
  `${roomPath(slug)}/${encodeURIComponent(channelType)}/${encodeURIComponent(chatId)}`;

/**
 * Every room the agent was given to. `null` on a kernel without the route
 * (404): the UI then shows nothing new and no error.
 */
export async function getAgentRoomAccess(
  slug: string,
): Promise<RoomAccessRoom[] | null> {
  return callJson<unknown>(roomPath(slug))
    .then(parseRoomAccess)
    .catch((cause: unknown) => {
      if (cause instanceof ApiError && cause.status === 404) return null;
      throw cause;
    });
}

/** Takes the access back for everyone in the room. */
export async function revokeRoomAccess(
  slug: string,
  channelType: string,
  chatId: string,
): Promise<number> {
  const body = await callJson<unknown>(placePath(slug, channelType, chatId), {
    method: "DELETE",
  });
  return isRecord(body) ? num(body["ended"]) : 0;
}

/** What a refresh or a binding came to, in one form. */
export type RoomAccessResult = {
  status: RoomAccessOutcome;
  covered: number;
  notCovered: number;
  detail: string | null;
};

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Reads the roster now and covers everyone on it, the administrator as giver.
 * The kernel answers 409 with the reason when nobody could be covered; that
 * is a result, not a failure.
 */
export async function refreshRoomAccess(
  slug: string,
  channelType: string,
  chatId: string,
): Promise<RoomAccessResult> {
  const body = await callJson<unknown>(
    `${placePath(slug, channelType, chatId)}/refresh`,
    { method: "POST" },
  ).catch((cause: unknown) => {
    if (cause instanceof ApiError && cause.status === 409) {
      return parseJson(cause.body);
    }
    throw cause;
  });
  const result = isRecord(body) ? outcomeOf(body["outcome"]) : null;
  return {
    status: result ?? "roster_unavailable",
    covered: isRecord(body) ? num(body["covered_count"]) : 0,
    notCovered: isRecord(body) ? num(body["not_covered_count"]) : 0,
    detail: isRecord(body) ? str(body["detail"]) : null,
  };
}

/** The additive `roomAccess` of a binding write; `null` on an older kernel. */
export function parseBindingRoomAccess(body: unknown): RoomAccessResult | null {
  if (!isRecord(body) || !isRecord(body["roomAccess"])) return null;
  const access = body["roomAccess"];
  const status = outcomeOf(access["status"]);
  if (!status) return null;
  return {
    status,
    covered: num(access["covered"]),
    notCovered: num(access["notCovered"]),
    detail: str(access["detail"]),
  };
}

/**
 * Binds a chat to an agent and says what the binding gave the people
 * in it. Same write as `setChannelBinding`, which drops the answer.
 */
export async function bindChat(
  channelType: string,
  channelKey: string,
  agentSlug: string,
): Promise<RoomAccessResult | null> {
  const body = await callJson<unknown>("/v1/admin/channels/binding", {
    method: "PUT",
    body: JSON.stringify({
      channel_type: channelType,
      channel_key: channelKey,
      agent_slug: agentSlug,
    }),
  });
  return parseBindingRoomAccess(body);
}
