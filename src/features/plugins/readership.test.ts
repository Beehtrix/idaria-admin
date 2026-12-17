/** The client and rules of an integration's discretion readership. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/core/api";

import {
  type Declaration,
  declarationOf,
  deleteReadership,
  draftOf,
  getReadership,
  putReadership,
  removalWidens,
  widens,
} from "./readership";

type Call = { url: string; init: RequestInit | undefined };

function stubFetch(status: number, payload: unknown): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return new Response(
        payload === undefined ? null : JSON.stringify(payload),
        { status, headers: { "content-type": "application/json" } },
      );
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

const row = {
  integration: "@idaria/plugin-web-search",
  sensitivity: "internal",
  readers: { kind: "set", ids: [] },
  acceptsSystems: [],
  acceptsClassifications: [],
  updatedBy: "admin@example.org",
  updatedAt: "2026-12-17T10:00:00.000Z",
};

function declaration(partial: Partial<Declaration> = {}): Declaration {
  return {
    sensitivity: "internal",
    readers: { kind: "set", ids: [] },
    acceptsSystems: [],
    acceptsClassifications: [],
    ...partial,
  };
}

describe("readership requests", () => {
  it("finds the plugin's row in the list", async () => {
    const calls = stubFetch(200, { readerships: [row] });
    await expect(getReadership("@idaria/plugin-web-search")).resolves.toEqual({
      ...row,
      readers: { kind: "set", ids: [] },
    });
    expect(calls[0]?.url).toBe("/bot-api/v1/admin/discretion/readerships");
  });

  it("answers null when the plugin is not declared", async () => {
    stubFetch(200, { readerships: [row] });
    await expect(getReadership("@acme/crm")).resolves.toBeNull();
  });

  it("treats a failed read as an error, never as not declared", async () => {
    stubFetch(503, { error: "unavailable" });
    await expect(getReadership("@acme/crm")).rejects.toBeInstanceOf(ApiError);
    stubFetch(200, { something: "else" });
    await expect(getReadership("@acme/crm")).rejects.toBeInstanceOf(ApiError);
  });

  it("declares and removes under the encoded plugin id", async () => {
    let calls = stubFetch(200, row);
    await putReadership("@idaria/plugin-web-search", declaration());
    expect(calls[0]?.url).toBe(
      "/bot-api/v1/admin/discretion/readerships/%40idaria%2Fplugin-web-search",
    );
    expect(calls[0]?.init?.method).toBe("PUT");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(declaration());

    calls = stubFetch(204, undefined);
    await deleteReadership("@idaria/plugin-web-search");
    expect(calls[0]?.init?.method).toBe("DELETE");
  });

  it("throws the kernel's refusal of a declaration", async () => {
    stubFetch(400, { error: "invalid_body" });
    await expect(
      putReadership("@acme/crm", declaration()),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe("the form", () => {
  it("starts an undeclared plugin at nobody, the choice that covers a person's own chats", () => {
    const draft = draftOf(null);
    expect(draft.choice).toBe("nobody");
    expect(declarationOf(draft)).toEqual({
      ok: true,
      declaration: declaration(),
    });
  });

  it("sends everyone and a sorted set of people without duplicates", () => {
    const base = draftOf(null);
    expect(declarationOf({ ...base, choice: "everyone" })).toEqual({
      ok: true,
      declaration: declaration({ readers: { kind: "everyone" } }),
    });
    expect(
      declarationOf({ ...base, choice: "people", people: "u-2\nu-1, u-2" }),
    ).toEqual({
      ok: true,
      declaration: declaration({
        readers: { kind: "set", ids: ["u-1", "u-2"] },
      }),
    });
  });

  it("names the first value the kernel would refuse", () => {
    const base = draftOf(null);
    expect(declarationOf({ ...base, choice: "people", people: " " })).toEqual({
      ok: false,
      problem: { field: "people", kind: "missing" },
    });
    const long = "u".repeat(201);
    expect(
      declarationOf({ ...base, choice: "people", people: `u ${long}` }),
    ).toEqual({
      ok: false,
      problem: { field: "people", kind: "invalid", value: long },
    });
    expect(
      declarationOf({ ...base, acceptsClassifications: "Health" }),
    ).toEqual({
      ok: false,
      problem: { field: "classifications", kind: "invalid", value: "Health" },
    });
    expect(declarationOf({ ...base, acceptsSystems: "a b!" })).toEqual({
      ok: false,
      problem: { field: "systems", kind: "invalid", value: "b!" },
    });
  });

  it("keeps the accepted systems and classes of a declaration it edits", () => {
    const stored = declaration({
      readers: { kind: "set", ids: ["u-1"] },
      sensitivity: "restricted",
      acceptsSystems: ["@acme/crm"],
      acceptsClassifications: ["health"],
    });
    expect(declarationOf(draftOf(stored))).toEqual({
      ok: true,
      declaration: stored,
    });
  });
});

describe("what asks first", () => {
  const people = (...ids: string[]) =>
    declaration({ readers: { kind: "set", ids } });

  it("a first declaration and fewer readers widen", () => {
    expect(widens(null, people("u-1"))).toBe(true);
    expect(widens(people("u-1", "u-2"), people("u-1"))).toBe(true);
    expect(
      widens(declaration({ readers: { kind: "everyone" } }), people()),
    ).toBe(true);
  });

  it("more readers and everyone narrow", () => {
    expect(widens(people("u-1"), people("u-1", "u-2"))).toBe(false);
    expect(
      widens(people(), declaration({ readers: { kind: "everyone" } })),
    ).toBe(false);
  });

  it("a newly accepted system or class, or an internal restricted system, widen", () => {
    expect(
      widens(people(), declaration({ acceptsSystems: ["@acme/crm"] })),
    ).toBe(true);
    expect(
      widens(people(), declaration({ acceptsClassifications: ["health"] })),
    ).toBe(true);
    expect(
      widens(declaration({ sensitivity: "restricted" }), declaration()),
    ).toBe(true);
    expect(
      widens(declaration(), declaration({ sensitivity: "restricted" })),
    ).toBe(false);
  });

  it("removing widens only a restricted declaration", () => {
    expect(removalWidens(declaration({ sensitivity: "restricted" }))).toBe(
      true,
    );
    expect(removalWidens(declaration())).toBe(false);
    expect(removalWidens(null)).toBe(false);
  });
});

describe("user ids", () => {
  it("takes every id the kernel stores, up to 200 characters", () => {
    const stored = declaration({
      readers: { kind: "set", ids: ["a+b/c", "x".repeat(200)] },
    });
    expect(declarationOf(draftOf(stored))).toEqual({
      ok: true,
      declaration: stored,
    });
  });
});
