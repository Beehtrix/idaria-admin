/** #2574 (ADR 0425, D4) — reading the 409 and adopting the old data. */
import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/core/api";

import {
  existingDataOf,
  hasExistingDataHint,
  summarizeExistingData,
  withAdoption,
} from "./existing-data";

/** As `sqlDataSummary` answers: unattributed names sit in `relations` too. */
const SUMMARY = {
  relations: [
    { name: "plg_p_a", kind: "table", rows: 4, estimated: false },
    { name: "plg_p_b", kind: "table", rows: 90, estimated: true },
  ],
  blueprint_schema: null,
  blueprint_relations: 0,
  blueprint_roles: [],
  kernel_tables: [{ name: "teams_cards", rows: 2, estimated: false }],
};

function refusal(status: number, code: string, extra: object = {}) {
  return new ApiError(
    status,
    "x",
    JSON.stringify({ code, message: "raw", ...extra }),
  );
}

describe("existingDataOf", () => {
  it("reads the summary of a 409 runtime.sql_existing_data", () => {
    const summary = existingDataOf(
      refusal(409, "runtime.sql_existing_data", { existing_data: SUMMARY }),
    );
    expect(summary?.relations.map((r) => r.name)).toEqual([
      "plg_p_a",
      "plg_p_b",
    ]);
    expect(summarizeExistingData(summary!)).toMatchObject({
      tables: 2,
      rows: 94,
      estimated: true,
      kernelTables: 1,
    });
  });

  it("ignores every other refusal", () => {
    expect(
      existingDataOf(refusal(409, "runtime.ledger_already_owned")),
    ).toBeNull();
    expect(
      existingDataOf(refusal(503, "runtime.sql_existing_data_unreadable")),
    ).toBeNull();
    expect(existingDataOf(new Error("x"))).toBeNull();
  });

  it("survives a summary of the wrong shape", () => {
    const summary = existingDataOf(
      refusal(409, "runtime.sql_existing_data", { existing_data: "nope" }),
    );
    expect(summary).toMatchObject({ relations: [], blueprint_schema: null });
  });
});

describe("withAdoption", () => {
  it("adds the flag only when ticked and SQL is asked", () => {
    expect(withAdoption({ sql: true }, true)).toEqual({
      sql: true,
      adopt_existing_data: true,
    });
    expect(withAdoption({ sql: true }, false)).toEqual({ sql: true });
    expect(withAdoption({ sql: false }, true)).toEqual({ sql: false });
    expect(
      withAdoption<{ sql?: boolean; public_paths?: string[] }>(
        { public_paths: ["/a"] },
        true,
      ),
    ).toEqual({
      public_paths: ["/a"],
    });
  });
});

describe("hasExistingDataHint", () => {
  it("reads the install job's missing SQL grant", () => {
    expect(
      hasExistingDataHint([{ kind: "sql", ledger: "l", existing_data: true }]),
    ).toBe(true);
    expect(hasExistingDataHint([{ kind: "sql", ledger: "l" }])).toBe(false);
    expect(hasExistingDataHint(undefined)).toBe(false);
  });
});
