import { describe, expect, it, vi } from "vitest";

import { requestTurnStop, stopTurn } from "./chat-stop";

function answering(status: number, body: unknown) {
  return vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  ) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe("stopping a chat turn", () => {
  it("asks the kernel to stop the chat's turn", async () => {
    const fetchImpl = answering(200, { status: "stopped" });
    expect(await requestTurnStop("s-1", fetchImpl)).toBe("stopped");
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/bot-api/chat/stop");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ sessionId: "s-1" });
  });

  it("keeps the stream open after a confirmed stop and cuts it only after the grace", async () => {
    const abort = vi.fn();
    const scheduled: Array<{ run: () => void; ms: number }> = [];
    const outcome = await stopTurn("s-1", 42, abort, {
      fetchImpl: answering(200, { status: "stopped" }),
      graceMs: 1234,
      schedule: (run, ms) => scheduled.push({ run, ms }),
    });
    expect(outcome).toBe("stopped");
    expect(abort).not.toHaveBeenCalled();
    expect(scheduled.map((s) => s.ms)).toEqual([1234]);
    scheduled[0]?.run();
    expect(abort).toHaveBeenCalledWith("s-1", 42);
  });

  it.each([
    ["the turn did not end in time", answering(200, { status: "stopping" })],
    ["no turn runs on this kernel", answering(200, { status: "not_running" })],
    ["the kernel has no stop route", answering(404, { error: "not_found" })],
    [
      "the kernel cannot be reached",
      vi.fn(async () => {
        throw new TypeError("network");
      }) as unknown as typeof fetch,
    ],
  ])("cuts the connection at once when %s", async (_label, fetchImpl) => {
    const abort = vi.fn();
    const outcome = await stopTurn("s-1", 42, abort, {
      fetchImpl,
      schedule: () => {
        throw new Error("no grace without a confirmed stop");
      },
    });
    expect(outcome).toBe("aborted");
    expect(abort).toHaveBeenCalledWith("s-1", 42);
  });

  it.each([
    ["the stop request never answers", () => new Promise<Response>(() => {})],
    [
      "the stop answer's body never ends",
      async () =>
        new Response(
          new ReadableStream({
            start() {
              // never enqueues and never closes
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    ],
  ])("cuts the connection after the deadline when %s", async (_label, impl) => {
    const abort = vi.fn();
    const fetchImpl = vi.fn(impl) as unknown as typeof fetch;
    const outcome = await stopTurn("s-1", 42, abort, {
      fetchImpl,
      requestTimeoutMs: 10,
      schedule: () => {
        throw new Error("no grace without a confirmed stop");
      },
    });
    expect(outcome).toBe("aborted");
    expect(abort).toHaveBeenCalledWith("s-1", 42);
    const [, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock
      .calls[0] as [string, RequestInit];
    expect(init.signal?.aborted).toBe(true);
  });
});
