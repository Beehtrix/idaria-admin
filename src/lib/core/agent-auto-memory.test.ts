import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * #2582 (ADR-0428) — the automatic memory switch reads as the kernel does:
 * anything but an explicit `true` is off, and the save sends the revision.
 */

function stubFetch(body: unknown): ReturnType<typeof vi.fn> {
  const spy = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", spy);
  return spy;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("agent automatic memory (ADR-0428)", () => {
  it("reads an explicit true as on and keeps the revision", async () => {
    stubFetch({ slug: "support", enabled: true, revision: 2 });
    const { getAgentAutoMemory } = await import("./agents");
    expect(await getAgentAutoMemory("support")).toEqual({
      slug: "support",
      enabled: true,
      revision: 2,
    });
  });

  it("reads anything else as off", async () => {
    stubFetch({ slug: "support", enabled: "true" });
    const { getAgentAutoMemory } = await import("./agents");
    expect((await getAgentAutoMemory("support")).enabled).toBe(false);
  });

  it("saves with PUT, the value and the expected revision", async () => {
    const spy = stubFetch({ ok: true, enabled: false, revision: 3 });
    const { setAgentAutoMemory } = await import("./agents");
    await setAgentAutoMemory("support", false, 2);
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/v1/admin/agents/support/auto-memory");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toEqual({
      enabled: false,
      expected_revision: 2,
    });
  });
});
