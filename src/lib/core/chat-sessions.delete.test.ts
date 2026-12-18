/**
 * #129 — deleting a chat while the server is unreachable must not drop it from
 * the list silently: the DELETE is retried once and, when both attempts fail,
 * `deleteSession` leaves the chat in place and reports `'failed'`.
 */
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  pendingFilesOf,
  useChatSessions,
  type UseChatSessionsResult,
} from "./chat-sessions";

const HERE = "inst-here";
const ME = "acct-1";
const T0 = 1_700_000_000_000;

function chat(id: string) {
  return {
    id,
    title: `Chat ${id}`,
    createdAt: T0,
    updatedAt: T0,
    messages: [
      { id: `${id}-m1`, role: "user", content: `text of ${id}`, startedAt: T0 },
    ],
  };
}

type DeleteAnswer = "ok" | "missing" | "error" | "unreachable";

function installServer(server: {
  sessions: ReturnType<typeof chat>[];
  deleteAnswers?: Record<string, DeleteAnswer[]>;
  deleteHold?: Record<string, Promise<void>>;
  puts?: string[];
}) {
  const deletes: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      if (url === "/bot-api/chat/sessions" && method === "GET") {
        const sessions = server.sessions.map((s) => ({
          id: s.id,
          title: s.title,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          messageCount: s.messages.length,
        }));
        return json({ sessions, instanceId: HERE, accountId: ME });
      }
      const m = /^\/bot-api\/chat\/sessions\/([^/]+)$/.exec(url);
      if (m && method === "GET") {
        const found = server.sessions.find(
          (s) => s.id === decodeURIComponent(m[1] ?? ""),
        );
        return found ? json(found) : json({ error: "not_found" }, 404);
      }
      if (m && method === "PUT") {
        server.puts?.push(decodeURIComponent(m[1] ?? ""));
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return json({
          ok: true,
          session: body,
          instanceId: HERE,
          accountId: ME,
        });
      }
      if (m && method === "DELETE") {
        const id = decodeURIComponent(m[1] ?? "");
        deletes.push(id);
        const hold = server.deleteHold?.[id];
        if (hold) await hold;
        const queue = server.deleteAnswers?.[id] ?? [];
        const answer = queue.length > 0 ? queue.shift()! : "ok";
        if (answer === "unreachable") throw new TypeError("fetch failed");
        if (answer === "error") return json({ error: "chat_unavailable" }, 503);
        if (answer === "missing") return json({ error: "not_found" }, 404);
        return new Response(null, { status: 204 });
      }
      return json({ error: "not_found" }, 404);
    }),
  );
  return deletes;
}

let root: Root;
let container: HTMLDivElement;
let latest: UseChatSessionsResult | null = null;

function Probe({ report }: { report: (r: UseChatSessionsResult) => void }) {
  const result = useChatSessions();
  useEffect(() => {
    report(result);
  });
  return null;
}

async function hydrate(): Promise<UseChatSessionsResult> {
  container = document.createElement("div");
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(Probe, {
        report: (r) => {
          latest = r;
        },
      }),
    );
  });
  for (let i = 0; i < 20 && latest?.hydrating; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
  // Let fire-and-forget PUTs and the debounced cache write settle.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 300));
  });
  if (!latest) throw new Error("hook did not render");
  return latest;
}

describe("deleteSession and an unreachable server", () => {
  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    latest = null;
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  it("keeps the chat and reports failure when both DELETE attempts fail", async () => {
    const deletes = installServer({
      sessions: [chat("keep"), chat("doomed")],
      deleteAnswers: { doomed: ["unreachable", "unreachable"] },
    });
    const result = await hydrate();
    expect(result.sessions.map((s) => s.id)).toEqual(["keep", "doomed"]);

    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.deleteSession("doomed");
    });

    expect(outcome).toBe("failed");
    expect(deletes).toEqual(["doomed", "doomed"]);
    expect(latest?.sessions.map((s) => s.id)).toEqual(["keep", "doomed"]);
  });

  it("deletes after one failed attempt and a retry that succeeds", async () => {
    const deletes = installServer({
      sessions: [chat("keep"), chat("doomed")],
      deleteAnswers: { doomed: ["error", "ok"] },
    });
    const result = await hydrate();

    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.deleteSession("doomed");
    });

    expect(outcome).toBe("deleted");
    expect(deletes).toEqual(["doomed", "doomed"]);
    expect(latest?.sessions.map((s) => s.id)).toEqual(["keep"]);
  });

  it("treats an already missing chat as deleted", async () => {
    const deletes = installServer({
      sessions: [chat("keep"), chat("doomed")],
      deleteAnswers: { doomed: ["missing"] },
    });
    const result = await hydrate();

    let outcome: string | undefined;
    await act(async () => {
      outcome = await result.deleteSession("doomed");
    });

    expect(outcome).toBe("deleted");
    expect(deletes).toEqual(["doomed"]);
    expect(latest?.sessions.map((s) => s.id)).toEqual(["keep"]);
  });

  it("drops a completion PUT that arrives while the delete is pending", async () => {
    const puts: string[] = [];
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    installServer({
      sessions: [chat("keep"), chat("doomed")],
      deleteHold: { doomed: hold },
      puts,
    });
    const result = await hydrate();
    puts.length = 0;

    let deleting!: Promise<string>;
    await act(async () => {
      deleting = result.deleteSession("doomed");
      latest?.persistById("doomed");
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(puts).toEqual([]);

    release();
    let outcome: string | undefined;
    await act(async () => {
      outcome = await deleting;
    });

    expect(outcome).toBe("deleted");
    expect(puts).toEqual([]);
    expect(latest?.sessions.map((s) => s.id)).toEqual(["keep"]);
  });

  it("flushes a deferred completion PUT when the delete fails", async () => {
    const puts: string[] = [];
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    installServer({
      sessions: [chat("keep"), chat("doomed")],
      deleteAnswers: { doomed: ["error", "unreachable"] },
      deleteHold: { doomed: hold },
      puts,
    });
    const result = await hydrate();
    puts.length = 0;

    let deleting!: Promise<string>;
    await act(async () => {
      deleting = result.deleteSession("doomed");
      latest?.persistById("doomed");
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(puts).toEqual([]);

    release();
    let outcome: string | undefined;
    await act(async () => {
      outcome = await deleting;
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(outcome).toBe("failed");
    expect(puts).toEqual(["doomed"]);
    expect(latest?.sessions.map((s) => s.id)).toEqual(["keep", "doomed"]);
  });
});

describe("pendingFilesOf", () => {
  it("reads the count of the generated_files_pending warning", () => {
    expect(
      pendingFilesOf({
        ok: true,
        routinesPaused: 0,
        warnings: [
          { code: "something_else" },
          { code: "generated_files_pending", params: { count: "2" } },
        ],
      }),
    ).toBe(2);
  });

  it("is 0 without that warning", () => {
    expect(pendingFilesOf({ ok: true, routinesPaused: 0 })).toBe(0);
    expect(pendingFilesOf({ warnings: [{ code: "other" }] })).toBe(0);
  });

  it("is 0 for a body of another shape", () => {
    expect(pendingFilesOf(null)).toBe(0);
    expect(pendingFilesOf("ok")).toBe(0);
    expect(pendingFilesOf({ warnings: "x" })).toBe(0);
    expect(
      pendingFilesOf({
        warnings: [{ code: "generated_files_pending", params: { count: "x" } }],
      }),
    ).toBe(0);
    expect(
      pendingFilesOf({ warnings: [{ code: "generated_files_pending" }] }),
    ).toBe(0);
  });
});
