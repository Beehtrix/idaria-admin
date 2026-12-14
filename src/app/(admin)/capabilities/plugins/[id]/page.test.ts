/**
 * WUI-5 — an unknown but well-formed plugin id answers 404 before anything
 * streams; an outage (no verdict) still renders the page.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [] }),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next-intl/server", () => ({ getTranslations: async () => () => "" }));

const { default: InstallPage } = await import("./install/page");
const { default: DetailPage } = await import("./page");

const params = Promise.resolve({ id: "pleo" });

const calls: string[] = [];

function kernelAnswers(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      calls.push(String(url));
      return new Response(JSON.stringify(body), { status });
    }),
  );
}

afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
});

describe("plugin pages answer 404 for an unknown plugin", () => {
  it("asks the store for the plugin", async () => {
    kernelAnswers(404, { code: "store.plugin_not_found" });
    await expect(
      DetailPage({ params, searchParams: Promise.resolve({}) } as never),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(InstallPage({ params })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(
      calls.every((url) => url.endsWith("/api/v1/store/plugins/pleo")),
    ).toBe(true);
  });

  it("renders on a bare 404 or an outage", async () => {
    kernelAnswers(404, { message: "Cannot GET" });
    await expect(
      DetailPage({ params, searchParams: Promise.resolve({}) } as never),
    ).resolves.toBeTruthy();
    await expect(InstallPage({ params })).resolves.toBeTruthy();
  });
});
