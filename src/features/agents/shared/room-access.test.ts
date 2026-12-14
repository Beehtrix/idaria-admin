import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/core/api";

const callJson = vi.fn();
vi.mock("@/lib/core/agents", () => ({
  callJson: (...args: unknown[]) => callJson(...args) as unknown,
}));

const {
  bindChat,
  getAgentRoomAccess,
  parseBindingRoomAccess,
  parseRoomAccess,
  refreshRoomAccess,
  revokeRoomAccess,
} = await import("./room-access");
const {
  roomAccessFeedback,
  roomAccessLine,
  roomAccessLines,
  roomAccessTotal,
  roomLabelIndex,
  roomPeople,
  shortChatId,
} = await import("./room-access-lines");

const CHAT = "19:a1b2c3d4e5f6a7b8c9d0@thread.v2";
const BOUND = "19:boundchat0000000000@thread.v2";

const person = (
  principal: string,
  how: string,
  givenBy: string | null,
  giverHolds = true,
) => ({
  principal,
  given_by: how === "admin" ? null : givenBy,
  admin: how === "admin" ? givenBy : null,
  how,
  source: how === "bound" ? "binding" : "invitation",
  giver_holds: giverHolds,
  since: "2026-12-04T10:00:00.000Z",
});

const invitation = {
  outcome: "granted",
  detail: null,
  covered_count: 2,
  not_covered_count: 1,
  not_covered: [{ principal: null, name: "dora", reason: "no_email" }],
  at: "2026-12-04T10:00:00.000Z",
};

/** The kernel's answer, as its router test builds it. */
const BODY = {
  rooms: [
    {
      channel_type: "teams",
      chat_id: CHAT,
      scope_id: null,
      bot_present: true,
      sources: ["invitation"],
      added_by: "user:marta@example.org",
      last_invitation: invitation,
      covered_count: 2,
      covered: [
        person("user:marta@example.org", "invited", "user:marta@example.org"),
        person("user:bob@example.org", "invited", "user:marta@example.org"),
      ],
    },
    {
      channel_type: "teams",
      chat_id: BOUND,
      scope_id: null,
      bot_present: false,
      sources: ["binding"],
      added_by: null,
      last_invitation: null,
      covered_count: 1,
      covered: [
        person("user:bob@example.org", "bound", "user:olga@example.org"),
      ],
    },
  ],
};

const noLabels = () => undefined;

afterEach(() => callJson.mockReset());

describe("parseRoomAccess", () => {
  it("reads rooms from an invitation and from a binding", () => {
    const rooms = parseRoomAccess(BODY);
    expect(rooms).toHaveLength(2);
    expect(rooms[0]).toMatchObject({
      channelType: "teams",
      chatId: CHAT,
      botPresent: true,
      sources: ["invitation"],
      addedBy: "user:marta@example.org",
      lastInvitation: {
        outcome: "granted",
        coveredCount: 2,
        notCoveredCount: 1,
        notCovered: [{ principal: null, name: "dora", reason: "no_email" }],
      },
    });
    expect(rooms[1]?.covered[0]).toMatchObject({
      principal: "user:bob@example.org",
      givenBy: "user:olga@example.org",
      source: "binding",
      giverHolds: true,
    });
  });

  it("drops what it cannot read instead of failing", () => {
    expect(parseRoomAccess(null)).toEqual([]);
    expect(parseRoomAccess({ rooms: "x" })).toEqual([]);
    const rooms = parseRoomAccess({
      rooms: [
        { channel_type: "teams" },
        {
          channel_type: "teams",
          chat_id: CHAT,
          covered: [{ principal: "user:x@y", how: "teleported" }],
          last_invitation: { outcome: "maybe" },
          not_covered: [],
        },
      ],
    });
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.covered).toEqual([]);
    expect(rooms[0]?.lastInvitation).toBeNull();
  });

  it("reads an administrator's access as resting on nobody", () => {
    const [room] = parseRoomAccess({
      rooms: [
        {
          channel_type: "teams",
          chat_id: CHAT,
          covered: [person("user:a@x", "admin", "user:olga@example.org")],
        },
      ],
    });
    expect(room?.covered[0]).toMatchObject({
      givenBy: null,
      admin: "user:olga@example.org",
      giverHolds: true,
    });
    // No sources sent: taken from the people covered.
    expect(room?.sources).toEqual(["invitation"]);
  });
});

describe("roomAccessLine", () => {
  const [invited, bound] = parseRoomAccess(BODY);

  it("words an invitation-only room", () => {
    const line = roomAccessLine(invited!, noLabels);
    expect(line).toMatchObject({
      sources: ["invitation"],
      active: 2,
      resting: 0,
      givers: ["user:marta@example.org"],
      refusal: null,
      named: false,
      label: shortChatId(CHAT),
    });
    expect(line.notCovered).toEqual([
      { principal: null, name: "dora", reason: "no_email" },
    ]);
  });

  it("words a binding-only room", () => {
    expect(roomAccessLine(bound!, noLabels)).toMatchObject({
      sources: ["binding"],
      active: 1,
      givers: ["user:olga@example.org"],
      botPresent: false,
      notCovered: [],
    });
  });

  it("orders both sources and takes the name the surface knows", () => {
    const [room] = parseRoomAccess({
      rooms: [
        {
          ...BODY.rooms[0],
          sources: ["binding", "invitation"],
          covered: [
            ...BODY.rooms[0]!.covered,
            person("user:carl@example.org", "bound", "user:olga@example.org"),
          ],
        },
      ],
    });
    const labels = roomLabelIndex([
      { channelType: "teams", key: CHAT, label: "Geschäftsführung" },
    ]);
    expect(roomAccessLine(room!, labels)).toMatchObject({
      sources: ["invitation", "binding"],
      label: "Geschäftsführung",
      named: true,
      active: 3,
      givers: ["user:marta@example.org", "user:olga@example.org"],
    });
  });

  it("marks access whose giver lost the agent as resting", () => {
    const [room] = parseRoomAccess({
      rooms: [
        {
          ...BODY.rooms[0],
          covered: [
            person(
              "user:marta@example.org",
              "invited",
              "user:marta@example.org",
              false,
            ),
            person(
              "user:bob@example.org",
              "invited",
              "user:marta@example.org",
              false,
            ),
            person("user:carl@example.org", "admin", "user:olga@example.org"),
          ],
        },
      ],
    });
    expect(roomAccessLine(room!, noLabels)).toMatchObject({
      active: 1,
      resting: 2,
      givers: ["user:olga@example.org"],
      restingGivers: ["user:marta@example.org"],
    });
  });

  it("names why an invitation gave nobody anything", () => {
    const [room] = parseRoomAccess({
      rooms: [
        {
          ...BODY.rooms[0],
          last_invitation: {
            ...invitation,
            outcome: "inviter_not_available",
            covered_count: 0,
          },
          covered: [],
        },
      ],
    });
    expect(roomAccessLine(room!, noLabels)).toMatchObject({
      active: 0,
      refusal: "inviter_not_available",
    });
  });

  it("lists rooms with somebody covered first", () => {
    const rooms = parseRoomAccess({
      rooms: [
        { channel_type: "teams", chat_id: "a-empty", covered: [] },
        BODY.rooms[1],
      ],
    });
    expect(roomAccessLines(rooms, noLabels).map((line) => line.chatId)).toEqual(
      [BOUND, "a-empty"],
    );
  });
});

describe("people of a room", () => {
  it("counts a person invited and bound once", () => {
    const [room] = parseRoomAccess({
      rooms: [
        {
          channel_type: "teams",
          chat_id: CHAT,
          sources: ["binding", "invitation"],
          // The kernel's covered_count would say 4.
          covered_count: 4,
          covered: [
            person("user:a@x", "invited", "user:m@x"),
            person("user:a@x", "bound", "user:o@x"),
            person("user:b@x", "invited", "user:m@x"),
            person("user:c@x", "bound", "user:o@x"),
          ],
        },
      ],
    });
    expect(roomPeople(room!.covered)).toEqual({
      active: ["user:a@x", "user:b@x", "user:c@x"],
      resting: [],
    });
    expect(roomAccessLine(room!, noLabels)).toMatchObject({
      active: 3,
      resting: 0,
    });
    expect(roomAccessTotal([room!])).toMatchObject({ people: 3 });
  });

  it("does not count as resting whom another access still holds", () => {
    const [room] = parseRoomAccess({
      rooms: [
        {
          channel_type: "teams",
          chat_id: CHAT,
          covered: [
            person("user:a@x", "invited", "user:m@x", false),
            person("user:a@x", "bound", "user:o@x"),
            person("user:b@x", "invited", "user:m@x", false),
            person("user:b@x", "joined", "user:m@x", false),
          ],
        },
      ],
    });
    expect(roomAccessLine(room!, noLabels)).toMatchObject({
      active: 1,
      resting: 1,
    });
  });
});

describe("roomAccessTotal", () => {
  it("counts rooms and people that hold now, each person once", () => {
    expect(roomAccessTotal(parseRoomAccess(BODY))).toEqual({
      rooms: 2,
      resting: 0,
      people: 2,
    });
  });

  it("does not count resting access", () => {
    const rooms = parseRoomAccess({
      rooms: [
        {
          channel_type: "teams",
          chat_id: CHAT,
          covered: [person("user:a@x", "invited", "user:m@x", false)],
        },
      ],
    });
    expect(roomAccessTotal(rooms)).toEqual({
      rooms: 0,
      resting: 1,
      people: 0,
    });
  });
});

describe("shortChatId", () => {
  it("keeps short ids", () => {
    expect(shortChatId("C123")).toBe("C123");
  });

  it("drops what every Teams id shares, then keeps head and tail", () => {
    expect(shortChatId(CHAT)).toBe("a1b2c3…b8c9d0");
    expect(shortChatId("19:meeting_abc@thread.v2")).toBe("meeting_abc");
    expect(
      shortChatId("19:0f1e2d3c4b5a69788796a5b4c3d2e1f0@thread.tacv2"),
    ).toBe("0f1e2d…d2e1f0");
  });

  it("tells apart rooms that differ only before the suffix", () => {
    const ids = [
      "19:4c1a7e0b9f2d4e6a8b3c5d7e9f1a2b3c@thread.v2",
      "19:4c1a7e0b9f2d4e6a8b3c5d7e9f1a2bff@thread.v2",
      "19:9d8c7b6a5f4e3d2c1b0a9f8e7d6c5b4a@thread.v2",
    ];
    expect(new Set(ids.map(shortChatId)).size).toBe(3);
  });

  it("keeps an id that is nothing but the shared parts", () => {
    expect(shortChatId("@thread.v2")).toBe("@thread.v2");
  });
});

describe("kernel calls", () => {
  it("answers null on a kernel without the route", async () => {
    callJson.mockRejectedValueOnce(new ApiError(404, "GET failed: 404"));
    await expect(getAgentRoomAccess("lohnbert")).resolves.toBeNull();
  });

  it("passes other failures on", async () => {
    callJson.mockRejectedValueOnce(new ApiError(500, "GET failed: 500"));
    await expect(getAgentRoomAccess("lohnbert")).rejects.toBeInstanceOf(
      ApiError,
    );
  });

  it("reads the list under the agent's slug", async () => {
    callJson.mockResolvedValueOnce(BODY);
    const rooms = await getAgentRoomAccess("lohn bert");
    expect(rooms).toHaveLength(2);
    expect(callJson).toHaveBeenCalledWith(
      "/v1/admin/agents/lohn%20bert/room-access",
    );
  });

  it("takes a room back by its encoded path", async () => {
    callJson.mockResolvedValueOnce({ ok: true, ended: 3 });
    await expect(revokeRoomAccess("lohnbert", "teams", CHAT)).resolves.toBe(3);
    expect(callJson).toHaveBeenCalledWith(
      `/v1/admin/agents/lohnbert/room-access/teams/${encodeURIComponent(CHAT)}`,
      { method: "DELETE" },
    );
  });

  it("reads a refused refresh (409) as a result", async () => {
    callJson.mockRejectedValueOnce(
      new ApiError(
        409,
        "POST failed: 409",
        JSON.stringify({
          outcome: "roster_unavailable",
          detail: "roster partial",
          covered_count: 0,
          not_covered_count: 0,
          not_covered: [],
        }),
      ),
    );
    await expect(refreshRoomAccess("lohnbert", "teams", CHAT)).resolves.toEqual(
      {
        status: "roster_unavailable",
        covered: 0,
        notCovered: 0,
        detail: "roster partial",
      },
    );
  });

  it("reads a granted refresh", async () => {
    callJson.mockResolvedValueOnce({
      outcome: "granted",
      detail: null,
      covered_count: 4,
      not_covered_count: 0,
    });
    await expect(
      refreshRoomAccess("lohnbert", "teams", CHAT),
    ).resolves.toMatchObject({ status: "granted", covered: 4 });
  });

  it("binds and reads what the binding gave", async () => {
    callJson.mockResolvedValueOnce({
      ok: true,
      bound_to: "lohnbert",
      roomAccess: { status: "granted", covered: 4, notCovered: 1 },
    });
    await expect(bindChat("teams", CHAT, "lohnbert")).resolves.toEqual({
      status: "granted",
      covered: 4,
      notCovered: 1,
      detail: null,
    });
    expect(callJson).toHaveBeenCalledWith("/v1/admin/channels/binding", {
      method: "PUT",
      body: JSON.stringify({
        channel_type: "teams",
        channel_key: CHAT,
        agent_slug: "lohnbert",
      }),
    });
  });

  it("binds on an older kernel without saying anything", async () => {
    callJson.mockResolvedValueOnce({ ok: true, bound_to: "lohnbert" });
    await expect(bindChat("teams", CHAT, "lohnbert")).resolves.toBeNull();
  });
});

describe("binding feedback", () => {
  it("confirms a granted line with the number of people", () => {
    expect(
      roomAccessFeedback({
        status: "granted",
        covered: 4,
        notCovered: 0,
        detail: null,
      }),
    ).toEqual({
      tone: "info",
      key: "granted",
      covered: 4,
      notCovered: 0,
      detail: null,
    });
  });

  it("warns when the line gives nobody the agent", () => {
    for (const status of [
      "inviter_not_available",
      "roster_unavailable",
      "inviter_unknown",
    ] as const) {
      expect(
        roomAccessFeedback({ status, covered: 0, notCovered: 0, detail: null }),
      ).toMatchObject({ tone: "warn", key: status });
    }
  });

  it("warns when the roster named nobody to cover", () => {
    expect(
      roomAccessFeedback({
        status: "granted",
        covered: 0,
        notCovered: 3,
        detail: null,
      }),
    ).toMatchObject({ tone: "warn", key: "granted_none", notCovered: 3 });
  });

  it("says nothing on an older kernel", () => {
    expect(roomAccessFeedback(null)).toBeNull();
    expect(parseBindingRoomAccess({ ok: true })).toBeNull();
    expect(
      parseBindingRoomAccess({ roomAccess: { status: "weird" } }),
    ).toBeNull();
  });
});

describe("texts for every outcome", () => {
  it("has a de and en text for each feedback, refusal and reason", async () => {
    const { ROOM_ACCESS_OUTCOMES } = await import("./room-access");
    for (const locale of ["de", "en"]) {
      const { room_access: texts } = (await import(
        `../../../../messages/${locale}/agent_org.json`
      )) as {
        room_access: {
          feedback: Record<string, string>;
          refusal: Record<string, string>;
          reason: Record<string, string>;
          source: Record<string, string>;
        };
      };
      for (const outcome of ROOM_ACCESS_OUTCOMES) {
        expect(texts.feedback[outcome]).toBeTruthy();
        if (outcome !== "granted") expect(texts.refusal[outcome]).toBeTruthy();
      }
      expect(texts.feedback["granted_none"]).toBeTruthy();
      expect(texts.feedback["line_none_title"]).toBeTruthy();
      expect(texts.feedback["refresh_none_title"]).toBeTruthy();
      for (const reason of ["no_email", "joined_later", "other"]) {
        expect(texts.reason[reason]).toBeTruthy();
      }
      for (const source of ["invitation", "binding", "both"]) {
        expect(texts.source[source]).toBeTruthy();
      }
    }
  });
});
