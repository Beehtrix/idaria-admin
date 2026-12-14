import type {
  RoomAccessOutcome,
  RoomAccessResult,
  RoomAccessRoom,
  RoomAccessSource,
  UncoveredPerson,
} from "./room-access";

/** The name a surface already knows for a chat, if any. */
export type RoomLabelOf = (
  channelType: string,
  chatId: string,
) => string | undefined;

export type KnownChat = {
  channelType: string;
  key: string;
  label: string;
};

/** Looks chat names up by channel type and key. */
export function roomLabelIndex(known: readonly KnownChat[]): RoomLabelOf {
  const byKey = new Map(
    known
      // A label that only repeats the key is no name.
      .filter((entry) => entry.label !== "" && entry.label !== entry.key)
      .map((entry) => [`${entry.channelType}\u0000${entry.key}`, entry.label]),
  );
  return (channelType, chatId) => byKey.get(`${channelType}\u0000${chatId}`);
}

const SHORT_HEAD = 6;
const SHORT_TAIL = 6;

/**
 * What every id of a channel shares and so tells nothing apart: the Teams
 * prefix `19:` and the thread suffixes (`@thread.v2`, `@thread.tacv2`, …).
 */
const SHARED_PREFIX = /^19:/;
const SHARED_SUFFIX = /@(?:thread\.(?:v2|tacv2|skype)|unq\.gbl\.spaces)$/;

/**
 * A chat id short enough for a line and still telling rooms apart:
 * the shared prefix and suffix dropped, then head … tail. The full id goes
 * into a title and a copy button.
 */
export function shortChatId(id: string): string {
  const core = id.replace(SHARED_SUFFIX, "").replace(SHARED_PREFIX, "");
  if (core.length <= SHORT_HEAD + SHORT_TAIL + 1) return core || id;
  return `${core.slice(0, SHORT_HEAD)}…${core.slice(-SHORT_TAIL)}`;
}

/** One room as the availability words it. */
export type RoomAccessLine = {
  channelType: string;
  chatId: string;
  /** The known name; else the id, shortened. */
  label: string;
  /** `false`: `label` is the shortened id (shown in mono). */
  named: boolean;
  /** Invitation first, then binding. */
  sources: RoomAccessSource[];
  /** People whose access holds now. */
  active: number;
  /** People whose giver may no longer use the agent. */
  resting: number;
  /** Who gave the access that holds, each once. */
  givers: string[];
  /** Whose access rests, because they may no longer use the agent. */
  restingGivers: string[];
  notCovered: UncoveredPerson[];
  /** The last invitation gave nobody anything, and why. */
  refusal: RoomAccessOutcome | null;
  botPresent: boolean;
};

const SOURCE_ORDER: readonly RoomAccessSource[] = ["invitation", "binding"];

const unique = (values: readonly string[]) => [...new Set(values)];

/** The people of a room, each once, though one may hold several rows. */
export type RoomPeople = {
  /** Principals with at least one access that holds. */
  active: string[];
  /** Principals whose every access rests. */
  resting: string[];
};

/**
 * The kernel keeps one row per person and source: someone invited and bound
 * holds two. People are counted by principal.
 */
export function roomPeople(covered: RoomAccessRoom["covered"]): RoomPeople {
  const active = unique(
    covered.filter((row) => row.giverHolds).map((row) => row.principal),
  );
  const holding = new Set(active);
  const resting = unique(
    covered
      .filter((row) => !row.giverHolds && !holding.has(row.principal))
      .map((row) => row.principal),
  );
  return { active, resting };
}

export function roomAccessLine(
  room: RoomAccessRoom,
  labelOf: RoomLabelOf,
): RoomAccessLine {
  const known = labelOf(room.channelType, room.chatId);
  const holding = room.covered.filter((person) => person.giverHolds);
  const resting = room.covered.filter((person) => !person.giverHolds);
  const giverOf = (person: RoomAccessRoom["covered"][number]) =>
    person.givenBy ?? person.admin ?? [];
  const outcome = room.lastInvitation?.outcome ?? null;
  const people = roomPeople(room.covered);
  return {
    channelType: room.channelType,
    chatId: room.chatId,
    label: known ?? shortChatId(room.chatId),
    named: known !== undefined,
    sources: SOURCE_ORDER.filter((source) => room.sources.includes(source)),
    active: people.active.length,
    resting: people.resting.length,
    givers: unique(holding.flatMap(giverOf)),
    restingGivers: unique(resting.flatMap(giverOf)),
    notCovered: room.lastInvitation?.notCovered ?? [],
    refusal: outcome === "granted" ? null : outcome,
    botPresent: room.botPresent,
  };
}

/** Rooms with somebody covered first, then by name. */
export function roomAccessLines(
  rooms: readonly RoomAccessRoom[],
  labelOf: RoomLabelOf,
): RoomAccessLine[] {
  return rooms
    .map((room) => roomAccessLine(room, labelOf))
    .sort(
      (a, b) =>
        Number(b.active > 0) - Number(a.active > 0) ||
        a.label.localeCompare(b.label),
    );
}

export type RoomAccessTotal = {
  /** Rooms where somebody has the agent now. */
  rooms: number;
  /** Rooms where the access only rests: nobody has it now. */
  resting: number;
  /** People who have it in at least one room, each once. */
  people: number;
};

export function roomAccessTotal(
  rooms: readonly RoomAccessRoom[],
): RoomAccessTotal {
  const people = rooms.map((room) => roomPeople(room.covered));
  return {
    rooms: people.filter((room) => room.active.length > 0).length,
    resting: people.filter(
      (room) => room.active.length === 0 && room.resting.length > 0,
    ).length,
    people: new Set(people.flatMap((room) => room.active)).size,
  };
}

/** What the canvas says after a line or a refresh. */
export type RoomAccessFeedback = {
  tone: "info" | "warn";
  /** `granted_none`: the roster was read but named nobody to cover. */
  key: RoomAccessOutcome | "granted_none";
  covered: number;
  notCovered: number;
  detail: string | null;
};

/** `null`: the kernel did not say (older kernel); then nothing is shown. */
export function roomAccessFeedback(
  result: RoomAccessResult | null,
): RoomAccessFeedback | null {
  if (!result) return null;
  const { status, covered, notCovered, detail } = result;
  const key = status === "granted" && covered === 0 ? "granted_none" : status;
  return {
    tone: key === "granted" ? "info" : "warn",
    key,
    covered,
    notCovered,
    detail,
  };
}
