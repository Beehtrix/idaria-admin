import { describe, expect, it } from "vitest";

import {
  agentInitials,
  attachmentRefsOf,
  classifyStreamRefusal,
  defaultNoticeKey,
  firstTurnSlug,
  messageUploadsOf,
  pinnedSlugOf,
  speakerAvatarUrl,
  titleAfterSend,
  titleSource,
} from "./chat-send";

const FILE = {
  storageKey: "web-chat/s1/abc/report.pdf",
  fileName: "report.pdf",
  contentType: "application/pdf",
  sizeBytes: 2048,
};

describe("turn files", () => {
  it("keeps display data on the message and only the key on the request", () => {
    expect(messageUploadsOf([FILE])).toEqual([
      {
        fileName: "report.pdf",
        contentType: "application/pdf",
        sizeBytes: 2048,
      },
    ]);
    expect(attachmentRefsOf([FILE])).toEqual([
      { storageKey: "web-chat/s1/abc/report.pdf" },
    ]);
  });

  it("names a files-only first message by its files", () => {
    expect(titleSource("", [FILE, { ...FILE, fileName: "b.csv" }])).toBe(
      "report.pdf, b.csv",
    );
    expect(titleSource("Frage", [FILE])).toBe("Frage");
  });
});

describe("titleAfterSend", () => {
  const turn = [
    { id: "u1", role: "user" as const, content: "Hallo", startedAt: 1 },
    { id: "a1", role: "assistant" as const, content: "Hi", startedAt: 2 },
  ];
  const text = "Bitte schreibe einen Satz: Wir kündigen das Lagerhaus.";

  it("names a chat nobody named yet after its first message", () => {
    expect(
      titleAfterSend({ title: "Neuer Chat", messages: [] }, text, []),
    ).toBe(text);
    expect(
      titleAfterSend({ title: "Neuer Chat", messages: [] }, "", [FILE]),
    ).toBe("report.pdf");
  });

  it("keeps a name given before the first message or kept through a reset", () => {
    // A reset empties the messages and keeps the title: the same state.
    expect(
      titleAfterSend({ title: "Lagerhaus-Kündigung", messages: [] }, text, []),
    ).toBe("Lagerhaus-Kündigung");
  });

  it("leaves the title alone once the chat has a turn", () => {
    expect(
      titleAfterSend({ title: "Neuer Chat", messages: turn }, text, []),
    ).toBe("Neuer Chat");
  });
});

describe("classifyStreamRefusal", () => {
  it("flags a deleted pin apart from an unavailable one (#2314)", () => {
    expect(
      classifyStreamRefusal(503, {
        error: "agent_unavailable",
        reason: "agent_deleted",
        slug: "hr",
      }),
    ).toEqual({ kind: "unavailable", reason: "agent_deleted", slug: "hr" });
    expect(
      classifyStreamRefusal(503, { error: "agent_unavailable", slug: "hr" }),
    ).toEqual({ kind: "unavailable", reason: "agent_unavailable", slug: "hr" });
  });

  it("knows no agent and a foreign attachment", () => {
    expect(classifyStreamRefusal(503, { error: "no_agents_active" })).toEqual({
      kind: "no_agents",
    });
    expect(
      classifyStreamRefusal(400, { code: "chat_upload.unknown_attachment" }),
    ).toEqual({ kind: "unknown_attachment" });
  });

  it("passes anything else on as the server's message", () => {
    expect(
      classifyStreamRefusal(409, {
        error: "agent_mismatch",
        message: "pinned",
      }),
    ).toEqual({ kind: "message", text: "pinned" });
    expect(classifyStreamRefusal(400, { error: "invalid_request" })).toEqual({
      kind: "message",
      text: "invalid_request",
    });
  });
});

describe("agent picker helpers", () => {
  it("maps notice codes, unknown ones to generic", () => {
    expect(defaultNoticeKey("agent_disabled")).toBe("agent_disabled");
    expect(defaultNoticeKey("something_new")).toBe("generic");
  });

  it("binds the first turn to the choice, the default, or the only agent", () => {
    const one = [{ slug: "a" }];
    const two = [{ slug: "a" }, { slug: "b" }];
    expect(firstTurnSlug("b", "a", two)).toBe("b");
    expect(firstTurnSlug(undefined, "a", two)).toBe("a");
    expect(firstTurnSlug(undefined, null, one)).toBe("a");
    // Several agents and no default: nobody is guessed (spec 2042 INV-7).
    expect(firstTurnSlug(undefined, null, two)).toBeUndefined();
  });

  it("builds initials", () => {
    expect(agentInitials("Mara Köhler")).toBe("MK");
    expect(agentInitials("hr")).toBe("HR");
    expect(agentInitials("  ")).toBe("?");
  });
});

describe("speakerAvatarUrl", () => {
  it("reaches the kernel avatar through the proxy and drops anything else", () => {
    expect(
      speakerAvatarUrl("/api/v1/admin/agents/a1/identity/avatar?v=3"),
    ).toBe("/bot-api/v1/admin/agents/a1/identity/avatar?v=3");
    expect(speakerAvatarUrl("https://example.com/x.png")).toBeNull();
    expect(speakerAvatarUrl(undefined)).toBeNull();
  });
});

describe("pinnedSlugOf", () => {
  const answer = (slug: string) => ({
    id: slug,
    role: "assistant" as const,
    content: "",
    startedAt: 0,
    speaker: { kind: "agent" as const, agentId: "a", slug, displayName: slug },
  });
  it("prefers the server snapshot", () => {
    expect(
      pinnedSlugOf({
        snapshot: { agentSlug: "picked", capturedAt: 1 },
        messages: [answer("other")],
      }),
    ).toBe("picked");
  });
  it("falls back to the latest agent speaker", () => {
    expect(
      pinnedSlugOf({ messages: [answer("first"), answer("second")] }),
    ).toBe("second");
  });
  it("ignores answers from before a dropped pin", () => {
    expect(
      pinnedSlugOf({ messages: [{ ...answer("dead"), startedAt: 5 }] }, 10),
    ).toBeUndefined();
  });
  it("never guesses when nothing is recorded", () => {
    expect(
      pinnedSlugOf({
        messages: [
          { id: "u", role: "user", content: "hi", startedAt: 0 },
          { ...answer("x"), speaker: { kind: "system" as const } },
        ],
      }),
    ).toBeUndefined();
  });
});
