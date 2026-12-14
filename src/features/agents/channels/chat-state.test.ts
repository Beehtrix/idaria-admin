import { describe, expect, it } from "vitest";

import { isQuietChat, isStaleBinding } from "./chat-state";

const unlisted = { stale: true, channel_type: "teams" };
const listed = { stale: false, channel_type: "teams" };

describe("chat state", () => {
  it("is quiet when the channel runs and does not list the key", () => {
    const list = { directory_types: ["teams"] };
    expect(isQuietChat(unlisted, list)).toBe(true);
    expect(isStaleBinding(unlisted, list)).toBe(false);
  });

  it("is stale when nothing serves the channel type", () => {
    const list = { directory_types: ["telegram"] };
    expect(isQuietChat(unlisted, list)).toBe(false);
    expect(isStaleBinding(unlisted, list)).toBe(true);
    expect(isStaleBinding(unlisted, undefined)).toBe(true);
  });

  it("is neither for a listed chat", () => {
    const list = { directory_types: ["teams"] };
    expect(isQuietChat(listed, list)).toBe(false);
    expect(isStaleBinding(listed, list)).toBe(false);
  });
});
