/**
 * A delayed abort names the stream it was meant for: once that stream has
 * ended and the person has sent the next message, the abort must leave the
 * new turn's stream alone.
 */
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  type StreamStoreContextValue,
  StreamStoreProvider,
  useStreamStore,
} from "./stream-store";

let root: Root;
let store: StreamStoreContextValue;

function Probe() {
  const value = useStreamStore();
  useEffect(() => {
    store = value;
  });
  return null;
}

beforeEach(async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(createElement(StreamStoreProvider, null, createElement(Probe))),
  );
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

function begin(sessionId: string): AbortSignal {
  act(() => {
    store.startTurn({ sessionId, pendingMessageId: "p", message: "hi" });
  });
  let claimed: AbortSignal | undefined;
  act(() => {
    claimed = store.claimRequest()?.signal;
  });
  if (!claimed) throw new Error("no request claimed");
  return claimed;
}

describe("stream store abort", () => {
  it("leaves a later turn alone when the abort names an earlier stream", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    begin("s-1");
    const stoppedStartedAt = store.get("s-1")?.startedAt;
    act(() => store.finish("s-1", "done"));

    vi.setSystemTime(2_000);
    const next = begin("s-1");
    act(() => store.abort("s-1", stoppedStartedAt));

    expect(next.aborted).toBe(false);
    expect(store.get("s-1")?.phase).toBe("pending");
  });

  it("aborts the stream it names", () => {
    const signal = begin("s-1");
    act(() => store.abort("s-1", store.get("s-1")?.startedAt));
    expect(signal.aborted).toBe(true);
    expect(store.get("s-1")?.phase).toBe("aborted");
  });
});
