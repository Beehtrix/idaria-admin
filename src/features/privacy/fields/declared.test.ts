import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, type FieldClassificationItem } from "@/lib/core/api";

import {
  acceptPluginDeclaration,
  declaredAcceptUrl,
  declaredByOf,
  isOverridable,
  listDeclaredPlugins,
  overrideFieldClassification,
  parseDeclaredPlugins,
  skipsWithReason,
} from "./api";
import {
  canOverride,
  type Formatter,
  ratingReasons,
  reasonText,
  rowActions,
  skipReasonCounts,
  type Translate,
} from "./field-text";

const ID = "0b6a4c1e-2f3d-4e5f-8a9b-0c1d2e3f4a5b";
const OPEN_ID = "1c7b5d2f-3a4e-4f60-9b0c-1d2e3f4a5b6c";

const item = (patch: Partial<FieldClassificationItem> = {}) =>
  ({
    id: ID,
    toolName: "crm_write",
    scope: "crm.lead",
    fieldPath: "status",
    label: null,
    valueShape: "text",
    relationModels: [],
    status: "suggested",
    reasons: [],
    configEntry: "crm_write:crm.lead/status",
    fingerprint: "fp-1",
    decision: null,
    firstSeenAt: "2026-12-01T00:00:00Z",
    lastSeenAt: "2026-12-01T00:00:00Z",
    seenCount: 1,
    ...patch,
  }) as FieldClassificationItem;

function respond(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockFetch(response: Response) {
  const fetchMock = vi.fn(async () => response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("declared plugins list", () => {
  it("reads plugins, tools, counts and the fields that need an override", () => {
    expect(
      parseDeclaredPlugins({
        plugins: [
          {
            pluginId: "@idaria/integration-crm",
            tools: [{ toolName: "crm_write", fields: ["code", "status", 7] }],
            open: 1,
            openFields: [
              {
                id: OPEN_ID,
                toolName: "crm_write",
                scope: "crm.lead",
                fieldPath: "code",
                status: "suggested",
              },
            ],
            needsReview: "not a list",
            needsOverride: [
              {
                id: ID,
                toolName: "crm_write",
                scope: "crm.lead",
                fieldPath: "next_step",
                status: "auto_revoked",
              },
              { toolName: "no id" },
              { id: "x", status: "made_up" },
            ],
            covered: 1,
            withdrawn: 0,
            notSeenYet: 3,
          },
          { pluginId: "" },
          null,
        ],
      }),
    ).toEqual([
      {
        pluginId: "@idaria/integration-crm",
        tools: [{ toolName: "crm_write", fields: ["code", "status"] }],
        open: 1,
        openFields: [
          {
            id: OPEN_ID,
            toolName: "crm_write",
            scope: "crm.lead",
            fieldPath: "code",
            status: "suggested",
          },
        ],
        needsOverride: [
          {
            id: ID,
            toolName: "crm_write",
            scope: "crm.lead",
            fieldPath: "next_step",
            status: "auto_revoked",
          },
        ],
        needsReview: [],
        covered: 1,
        withdrawn: 0,
        notSeenYet: 3,
      },
    ]);
  });

  it("treats a malformed body as no declaration and missing counts as zero", () => {
    expect(parseDeclaredPlugins(null)).toEqual([]);
    expect(parseDeclaredPlugins({ plugins: "x" })).toEqual([]);
    expect(parseDeclaredPlugins({ plugins: [{ pluginId: "p" }] })).toEqual([
      {
        pluginId: "p",
        tools: [],
        open: 0,
        openFields: [],
        needsOverride: [],
        needsReview: [],
        covered: 0,
        withdrawn: 0,
        notSeenYet: 0,
      },
    ]);
  });

  it("shows nothing on a kernel without the route", async () => {
    mockFetch(respond(404, { error: "not_found" }));
    await expect(listDeclaredPlugins()).resolves.toEqual([]);
  });

  it("fails on any other error", async () => {
    mockFetch(respond(500, { error: "field_classification_query_failed" }));
    await expect(listDeclaredPlugins()).rejects.toBeInstanceOf(ApiError);
  });
});

describe("taking a declaration over", () => {
  it("encodes plugin ids with slash and at sign", () => {
    expect(declaredAcceptUrl("@idaria/integration-crm")).toBe(
      "/bot-api/v1/admin/privacy/field-classification/declared/%40idaria%2Fintegration-crm/accept",
    );
  });

  it("posts and reads the batch result", async () => {
    const fetchMock = mockFetch(
      respond(200, {
        batchId: "batch-1",
        applied: [{ id: ID, entry: "crm_write:crm.lead/status" }],
        skipped: [
          { id: "a", reason: "personal" },
          { id: "b", reason: "already_covered" },
          { id: "c", reason: "personal" },
          { id: "d", reason: "detector_hit" },
        ],
        remaining: 0,
      }),
    );
    const result = await acceptPluginDeclaration("de.example.crm", [OPEN_ID]);
    expect(fetchMock).toHaveBeenCalledWith(
      declaredAcceptUrl("de.example.crm"),
      expect.objectContaining({ method: "POST" }),
    );
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    // Only the fields the admin saw in the dialog.
    expect(JSON.parse(String(init.body))).toEqual({ ids: [OPEN_ID] });
    expect(result.batchId).toBe("batch-1");
    expect(result.applied).toHaveLength(1);
    expect(skipsWithReason(result, "personal")).toBe(2);
    expect(skipsWithReason(result, "detector_hit")).toBe(1);
    expect(skipReasonCounts(result.skipped)).toEqual([
      { code: "personal", count: 2 },
      { code: "already_covered", count: 1 },
      { code: "detector_hit", count: 1 },
    ]);
  });

  it("surfaces a refusal as ApiError", async () => {
    mockFetch(respond(404, { error: "no_declaration" }));
    await expect(acceptPluginDeclaration("p", [OPEN_ID])).rejects.toMatchObject(
      {
        status: 404,
        code: "no_declaration",
      },
    );
  });
});

describe("override of a personal rating", () => {
  it("posts confirm with the override flag and the fingerprint", async () => {
    const fetchMock = mockFetch(respond(200, { item: item() }));
    await overrideFieldClassification(ID, "fp-1");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      `/bot-api/v1/admin/privacy/field-classification/${ID}/decision`,
    );
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      action: "confirm",
      fingerprint: "fp-1",
      override: true,
    });
  });

  it("recognises a confirm the override would allow", () => {
    const body = (value: unknown) => JSON.stringify(value);
    expect(
      isOverridable(
        new ApiError(
          409,
          "x",
          body({
            error: "action_not_allowed",
            status: "personal",
            overridable: true,
          }),
        ),
      ),
    ).toBe(true);
    expect(
      isOverridable(
        new ApiError(409, "x", body({ error: "action_not_allowed" })),
      ),
    ).toBe(false);
    expect(isOverridable(new ApiError(409, "x", "not json"))).toBe(false);
    expect(isOverridable(new Error("x"))).toBe(false);
  });

  it("is offered only where the kernel says so, or after a 409", () => {
    const personal = item({ status: "personal" });
    expect(canOverride({ ...personal, overridable: true })).toBe(true);
    expect(canOverride({ ...personal, overridable: false })).toBe(false);
    // An older kernel sends no flag: no override button.
    expect(canOverride(personal)).toBe(false);
    expect(canOverride(personal, true)).toBe(true);
  });

  it("drops the plain confirm where only the override releases", () => {
    const revoked = item({ status: "auto_revoked" });
    expect(rowActions({ ...revoked, overridable: true })).toEqual([
      "keep_masked",
    ]);
    expect(rowActions(revoked, true)).toEqual(["keep_masked"]);
    expect(rowActions(revoked)).toEqual(["confirm", "keep_masked"]);
    expect(rowActions(item({ status: "personal" }))).toEqual(["keep_masked"]);
  });

  it("names the rating's reasons in the warning, not the declaration", () => {
    expect(
      ratingReasons(
        item({
          status: "auto_revoked",
          reasons: [
            { code: "auto_revoked" },
            { code: "identity_hit", hitTypes: ["email"] },
            { code: "plugin_declared" },
          ],
        }),
      ).map((reason) => reason.code),
    ).toEqual(["identity_hit"]);
  });
});

describe("declaration on a field", () => {
  it("reads declaredBy and tolerates older kernels", () => {
    expect(declaredByOf({ ...item(), declaredBy: "de.example.crm" })).toBe(
      "de.example.crm",
    );
    expect(declaredByOf({ ...item(), declaredBy: null })).toBeNull();
    expect(declaredByOf(item())).toBeNull();
  });

  it("has texts for the new reason codes", () => {
    const t = vi.fn(
      (key: string, values?: Record<string, unknown>) =>
        `${key}${values ? JSON.stringify(values) : ""}`,
    ) as unknown as Translate;
    const format = {
      list: (values: string[]) => values.join(", "),
    } as unknown as Formatter;
    expect(
      reasonText({ code: "plugin_declared", pluginId: "p1" }, t, format),
    ).toBe('reason.plugin_declared{"plugin":"p1"}');
    expect(
      reasonText({ code: "declaration_withdrawn", pluginId: "p1" }, t, format),
    ).toBe('reason.declaration_withdrawn{"plugin":"p1"}');
    expect(reasonText({ code: "admin_override" }, t, format)).toBe(
      "reason.admin_override",
    );
  });
});
