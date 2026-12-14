/** #2650 (ADR 0441) — kept data of an earlier installation on install. */
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, createInstallJob } from "@/lib/core/api";

import {
  configureRefusal,
  confirmInstallRefusal,
  installRefusal,
  isKeptDataUnreadable,
  isRefusalConfirmed,
  pendingRefusal,
} from "./install-confirm";
import {
  boundList,
  keptDataView,
  parseKeptDataSummary,
  profileKeptDataSkip,
} from "./install-kept-data";

function refusal(status: number, body: unknown): ApiError {
  return new ApiError(status, "refused", JSON.stringify(body));
}

const KEPT = {
  memory_trees: [
    { path: "/memories/plugins/p/", kind: "plugin_wide" },
    { path: "/memories/agents/a/p/", kind: "agent_scope" },
  ],
  kernel_tables: [
    { name: "plugin_kv", rows: 12, estimated: false },
    { name: "plugin_jobs", rows: 4000, estimated: true },
    { name: "plugin_files", rows: null, estimated: false },
    { name: "plugin_empty", rows: 0, estimated: false },
  ],
  object_files: 3,
};

describe("parseKeptDataSummary", () => {
  it("reads trees, tables and files", () => {
    expect(parseKeptDataSummary(KEPT)).toEqual({
      memoryTrees: [
        { path: "/memories/plugins/p/", kind: "plugin_wide" },
        { path: "/memories/agents/a/p/", kind: "agent_scope" },
      ],
      kernelTables: [
        { name: "plugin_kv", rows: 12, estimated: false },
        { name: "plugin_jobs", rows: 4000, estimated: true },
        { name: "plugin_files", rows: null, estimated: false },
      ],
      objectFiles: 3,
    });
  });

  it("drops malformed entries and keeps unknown counts unknown", () => {
    expect(
      parseKeptDataSummary({
        memory_trees: [{ path: "" }, { path: "/x/", kind: "new_kind" }, 7],
        kernel_tables: [{ rows: 1 }, { name: "t", rows: -1, estimated: "y" }],
        object_files: "many",
      }),
    ).toEqual({
      memoryTrees: [{ path: "/x/", kind: null }],
      kernelTables: [{ name: "t", rows: null, estimated: false }],
      objectFiles: null,
    });
  });

  it("is null for a summary that is not an object", () => {
    expect(parseKeptDataSummary(undefined)).toBeNull();
    expect(parseKeptDataSummary([])).toBeNull();
    expect(parseKeptDataSummary("x")).toBeNull();
  });

  it("leaves out tables without rows, like the kernel", () => {
    expect(
      parseKeptDataSummary({
        kernel_tables: [
          { name: "a", rows: 0, estimated: false },
          { name: "b", rows: 0, estimated: true },
        ],
      })?.kernelTables.map((table) => table.name),
    ).toEqual(["b"]);
  });
});

describe("keptDataView", () => {
  it("tells unreadable, empty and listed apart", () => {
    expect(keptDataView(null)).toEqual({ state: "unreadable" });
    expect(
      keptDataView({ memoryTrees: [], kernelTables: [], objectFiles: 0 }),
    ).toEqual({ state: "empty" });
    const unknownFiles = {
      memoryTrees: [],
      kernelTables: [],
      objectFiles: null,
    };
    expect(keptDataView(unknownFiles)).toEqual({
      state: "listed",
      summary: unknownFiles,
    });
  });
});

describe("boundList", () => {
  it("shows the first ten and counts the rest", () => {
    const items = Array.from({ length: 13 }, (_, index) => index);
    expect(boundList(items)).toEqual({
      shown: items.slice(0, 10),
      more: 3,
    });
    expect(boundList([1, 2])).toEqual({ shown: [1, 2], more: 0 });
  });
});

describe("profileKeptDataSkip", () => {
  it("tells a failed check from found data", () => {
    expect(profileKeptDataSkip(null)).toBe("unchecked");
    expect(profileKeptDataSkip(KEPT)).toBe("checked");
  });
});

describe("retry decisions", () => {
  const kept = refusal(409, { code: "install.kept_data" });
  const blueprint = refusal(409, {
    code: "install.system_function_confirmation_required",
  });

  it("asks again only for what was not confirmed yet", () => {
    expect(pendingRefusal(kept, {})?.kind).toBe("kept_data");
    expect(pendingRefusal(kept, { adoptKeptData: true })).toBeNull();
    expect(pendingRefusal(blueprint, { adoptKeptData: true })?.kind).toBe(
      "system_function",
    );
  });

  it("asks at configure time only about kept data", () => {
    expect(configureRefusal(kept, { confirmBlueprint: true })?.kind).toBe(
      "kept_data",
    );
    expect(configureRefusal(blueprint, {})).toBeNull();
    expect(configureRefusal(kept, { adoptKeptData: true })).toBeNull();
  });

  it("knows the retryable failed check", () => {
    expect(
      isKeptDataUnreadable(
        refusal(503, { code: "install.kept_data_unreadable" }),
      ),
    ).toBe(true);
    expect(isKeptDataUnreadable(kept)).toBe(false);
  });
});

describe("installRefusal with kept data", () => {
  it("reads the kept-data summary out of the refusal", () => {
    const result = installRefusal(
      refusal(409, {
        code: "install.kept_data",
        message: "kept",
        details: { kept_data: KEPT },
      }),
    );
    expect(result?.kind).toBe("kept_data");
    expect(result?.kind === "kept_data" && result.summary?.objectFiles).toBe(3);
  });

  it("stays confirmable without a readable summary", () => {
    expect(installRefusal(refusal(409, { code: "install.kept_data" }))).toEqual(
      { kind: "kept_data", summary: null },
    );
    expect(
      installRefusal(
        refusal(409, { code: "install.kept_data", details: { kept_data: 1 } }),
      ),
    ).toEqual({ kind: "kept_data", summary: null });
  });

  it("does not treat the unreadable check as a confirmation", () => {
    expect(
      installRefusal(refusal(503, { code: "install.kept_data_unreadable" })),
    ).toBeNull();
  });
});

describe("confirmInstallRefusal", () => {
  const kept = { kind: "kept_data", summary: null } as const;

  it("adopts kept data and keeps an blueprint confirmation", () => {
    expect(confirmInstallRefusal(kept, { confirmBlueprint: true })).toEqual({
      confirmBlueprint: true,
      adoptKeptData: true,
    });
  });

  it("confirms an blueprint and keeps an adoption", () => {
    expect(
      confirmInstallRefusal(
        { kind: "system_function" },
        { adoptKeptData: true },
      ),
    ).toEqual({ confirmBlueprint: true, adoptKeptData: true });
  });

  it("knows which refusals were already confirmed", () => {
    expect(isRefusalConfirmed(kept, { confirmBlueprint: true })).toBe(false);
    expect(isRefusalConfirmed(kept, { adoptKeptData: true })).toBe(true);
    expect(
      isRefusalConfirmed({ kind: "system_function" }, { adoptKeptData: true }),
    ).toBe(false);
  });
});

describe("createInstallJob", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubFetch(): { body: unknown }[] {
    const calls: { body: unknown }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({
          body:
            typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
        });
        return new Response(JSON.stringify({ job: { id: "j" } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }),
    );
    return calls;
  }

  it("sends no body without a confirmation", async () => {
    const calls = stubFetch();
    await createInstallJob("p");
    expect(calls[0]?.body).toBeUndefined();
  });

  it("sends adopt_kept_data alone or with confirm_blueprint", async () => {
    const calls = stubFetch();
    await createInstallJob("p", { adoptKeptData: true });
    await createInstallJob("p", {
      adoptKeptData: true,
      confirmBlueprint: true,
    });
    expect(calls[0]?.body).toEqual({ adopt_kept_data: true });
    expect(calls[1]?.body).toEqual({
      confirm_blueprint: true,
      adopt_kept_data: true,
    });
  });
});
