import { describe, expect, it } from "vitest";

import { failureFromEvent } from "./chat-failure";
import { type BuilderChatItem, withAttachedUserLine } from "./use-builder-turn";

describe("failureFromEvent", () => {
  it("does not treat a stop the administrator asked for as a failure", () => {
    expect(failureFromEvent("builder.turn_stopped", "stopped")).toBeNull();
  });

  it("names a turn that ran out of time", () => {
    expect(failureFromEvent("builder.turn_timeout", "t")).toEqual({
      kind: "timeout",
    });
  });

  it("keeps resume failures apart from provider errors", () => {
    expect(failureFromEvent("builder.resume_exhausted", "gave up")).toEqual({
      kind: "resume",
      message: "gave up",
    });
  });
});

describe("withAttachedUserLine", () => {
  const user = (key: string, text: string): BuilderChatItem => ({
    kind: "message",
    key,
    role: "user",
    text,
  });

  it("does not repeat the running turn's message already on screen", () => {
    const items = [user("a", "hello")];
    expect(withAttachedUserLine(items, "hello", "b")).toBe(items);
  });

  it("shows the running turn's message when this tab never saw it", () => {
    expect(withAttachedUserLine([user("a", "earlier")], "hello", "b")).toEqual([
      user("a", "earlier"),
      user("b", "hello"),
    ]);
  });
});
