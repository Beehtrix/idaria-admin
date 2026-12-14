/** #2574 (ADR 0425) — inventory sums, the delete gate and the error texts. */
import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/core/api";

import de from "../../../../messages/de/plugin_data.json";
import en from "../../../../messages/en/plugin_data.json";
import {
  confirmMatches,
  declarationRows,
  evidenceKey,
  hasAnyData,
  hasDeletable,
  offersReload,
  outcomeUnknown,
  PLUGIN_DATA_ERROR_CODES,
  pluginDataErrorCode,
  previewMatches,
  purgeBlock,
  summarizeInventory,
  toggledInclude,
} from "./plugin-data-model";
import { inventory } from "./test-inventory";

const coded = (code: string, status = 409) =>
  new ApiError(status, "x", JSON.stringify({ code, message: "raw text" }));

describe("pluginDataErrorCode", () => {
  it("maps every code the kernel answers (routes/pluginData.ts, pluginDataPurge.ts)", () => {
    for (const code of [
      "invalid_id",
      "invalid_body",
      "read_failed",
      "unavailable",
      "other_plugin_installed",
      "known_ids_incomplete",
      "inventory_changed",
      "busy",
      "installed",
      "sql_granted",
      "audit_unavailable",
      "include_invalid",
      "dependent_objects",
      "database_rights_missing",
      "timeout",
      "audit_failed",
      "purge_failed",
      "preview_invalid",
      "confirm_mismatch",
      "outcome_unknown",
      "declarations_pending",
    ]) {
      expect(pluginDataErrorCode(coded(`plugin_data.${code}`))).toBe(code);
    }
  });

  it("has a text and a next step in both languages for every code", () => {
    for (const code of [...PLUGIN_DATA_ERROR_CODES, "generic"]) {
      for (const messages of [de, en]) {
        expect(messages.error).toHaveProperty(code);
        expect(messages.todo).toHaveProperty(code);
      }
    }
  });

  it("knows nothing else", () => {
    expect(pluginDataErrorCode(coded("plugin_data.brand_new"))).toBeNull();
    expect(pluginDataErrorCode(coded("runtime.not_installed"))).toBeNull();
    expect(pluginDataErrorCode(new Error("plugin_data.busy"))).toBeNull();
  });

  it("offers a fresh preview only where one helps", () => {
    expect(offersReload("inventory_changed")).toBe(true);
    expect(offersReload("preview_invalid")).toBe(true);
    expect(offersReload("include_invalid")).toBe(true);
    expect(offersReload("known_ids_incomplete")).toBe(true);
    expect(offersReload("declarations_pending")).toBe(true);
    expect(offersReload("busy")).toBe(false);
    expect(offersReload(null)).toBe(false);
    expect(outcomeUnknown("outcome_unknown")).toBe(true);
  });

  it("never says „nothing deleted“ for an unknown outcome", () => {
    expect(de.error.outcome_unknown).not.toContain("nichts gelöscht");
    expect(en.error.outcome_unknown).not.toContain("Nothing was deleted");
  });
});

describe("summarizeInventory", () => {
  it("sums tables, marks estimates and names the blueprint schema", () => {
    const summary = summarizeInventory(
      inventory({
        relations: [
          {
            name: "plg_p_a",
            kind: "table",
            rows: 10,
            estimated: false,
            evidence: "ledger",
          },
          {
            name: "plg_p_v",
            kind: "view",
            rows: null,
            estimated: false,
            evidence: "migration",
          },
        ],
        unattributed: [
          {
            name: "plg_p_b",
            kind: "table",
            rows: 1000,
            estimated: true,
            also_prefix_of: [],
          },
        ],
        blueprint: { ...inventory().blueprint, schema_exists: true },
        kernel_tables: [
          {
            name: "teams_attachments",
            rows: 3,
            estimated: false,
            holds_object_files: true,
          },
          { name: "teams_cards", rows: 0, estimated: false },
        ],
        memory: [{ path: "/memories/agents/p", kind: "plugin_wide" }],
      }),
    );
    expect(summary).toEqual({
      tables: 2,
      rows: 1010,
      estimated: true,
      blueprintSchema: "plg_p",
      kernelTables: 1,
      memoryTrees: 1,
      objectFiles: true,
    });
  });
});

describe("the delete gate", () => {
  it("needs the exact id", () => {
    expect(confirmMatches("", "p")).toBe(false);
    expect(confirmMatches("P", "p")).toBe(false);
    expect(confirmMatches("p ", "p")).toBe(false);
    expect(confirmMatches("@idaria/p", "@idaria/p")).toBe(true);
  });

  it("binds the preview to the selection on screen", () => {
    const inv = inventory({ include: ["a", "b"] });
    expect(previewMatches(inv, ["b", "a"])).toBe(true);
    expect(previewMatches(inv, ["a"])).toBe(false);
  });

  it("toggles one name, sorted", () => {
    expect(toggledInclude(["b"], "a", true)).toEqual(["a", "b"]);
    expect(toggledInclude(["a", "b"], "a", false)).toEqual(["b"]);
  });

  it("finds nothing to delete when only kept names remain", () => {
    const keptOnly = inventory({
      unattributed: [
        {
          name: "plg_p_x",
          kind: "table",
          rows: 1,
          estimated: false,
          also_prefix_of: [],
        },
      ],
      contested: [
        { name: "shared", kind: "table", reason: "claimed", claimed_by: ["q"] },
      ],
    });
    expect(hasDeletable(keptOnly)).toBe(false);
    expect(hasDeletable({ ...keptOnly, include: ["plg_p_x"] })).toBe(true);
  });

  it("counts a ledger alone as data, like the kernel's listing", () => {
    expect(hasAnyData(inventory())).toBe(false);
    expect(hasAnyData(inventory({ ledger_present: true }))).toBe(true);
    expect(hasDeletable(inventory({ ledger_present: true }))).toBe(false);
  });
});

describe("ADR 0426 evidence and declarations", () => {
  it("names each kind of own evidence, and nothing without one", () => {
    expect(evidenceKey("ledger")).toBe("relations.evidence_ledger");
    expect(evidenceKey("migration")).toBe("relations.evidence_migration");
    expect(evidenceKey("declaration")).toBe("relations.evidence_declaration");
    expect(evidenceKey("brand_new")).toBe("relations.evidence_unknown");
    expect(evidenceKey(null)).toBeNull();
    expect(evidenceKey(undefined)).toBeNull();
  });

  it("has a text for every evidence key in both languages", () => {
    for (const evidence of ["ledger", "migration", "declaration", "x"]) {
      const key = evidenceKey(evidence)!.split(".")[1]!;
      expect(de.relations).toHaveProperty(key);
      expect(en.relations).toHaveProperty(key);
    }
  });

  it("counts stored declaration rows as data a purge deletes", () => {
    const declared = inventory({ person_data_declarations: 2 });
    expect(declarationRows(declared)).toBe(2);
    expect(declarationRows(inventory())).toBe(0);
    expect(hasAnyData(declared)).toBe(true);
    expect(hasDeletable(declared)).toBe(true);
    expect(hasAnyData(inventory())).toBe(false);
  });

  it("blocks the delete for incomplete ids first, then a pending declaration", () => {
    const pending = { warnings: [{ code: "declarations_pending" }] };
    expect(purgeBlock(inventory())).toBeNull();
    expect(purgeBlock(inventory(pending))).toBe("declarations_pending");
    expect(
      purgeBlock(inventory({ ...pending, known_ids_incomplete: true })),
    ).toBe("known_ids_incomplete");
  });

  it("has a text for the pending-declaration warning in both languages", () => {
    expect(de.warning).toHaveProperty("declarations_pending");
    expect(en.warning).toHaveProperty("declarations_pending");
  });
});
