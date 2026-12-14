/**
 * #2574 (ADR 0425, D6) — the listing reads the kernel's `LeftoverPlugin`
 * (`platform/pluginDataService.ts`): estimated rows, a ledger that nothing
 * else stands for, and the rows in idaria's own tables.
 */
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LeftoverPlugin } from "./plugin-data-api";
import { PluginDataScreen } from "./plugin-data-screen";
import { installKernel, json, mount, unmount } from "./test-render";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/capabilities/plugin-data",
}));

function leftover(patch: Partial<LeftoverPlugin>): LeftoverPlugin {
  return {
    plugin_id: "@idaria/p",
    package_missing: false,
    ledger: false,
    relations: 0,
    unattributed: 0,
    estimated_rows: 0,
    rows_estimated: true,
    has_blueprint: false,
    blueprint_schema: false,
    blueprint_roles: 0,
    owned_rows: 0,
    kernel_tables_with_rows: 0,
    memory_trees: 0,
    ...patch,
  };
}

afterEach(unmount);

describe("PluginDataScreen", () => {
  it("shows tables with their estimated rows and the rows in idaria tables", async () => {
    installKernel(() =>
      json({
        plugins: [
          leftover({
            ledger: true,
            relations: 2,
            estimated_rows: 1200,
            owned_rows: 7,
            kernel_tables_with_rows: 1,
          }),
        ],
        unknown_namespaces: [],
      }),
    );
    const view = await mount(createElement(PluginDataScreen));
    const text = view.textContent ?? "";
    expect(text).toContain("2 Tabellen");
    expect(text).toMatch(/≈ 1[.,]?200 Zeilen/);
    expect(text).toContain("≈ 7 Einträge in 1 Tabelle von idaria");
    expect(text).not.toContain("Migrations-Ledger");
  });

  it("lists a plugin whose only leftover is its person-data declaration", async () => {
    installKernel(() =>
      json({
        plugins: [leftover({ person_data_declarations: 2 })],
        unknown_namespaces: [],
      }),
    );
    const view = await mount(createElement(PluginDataScreen));
    expect(view.textContent).toContain(
      "2 Einträge der Deklaration personenbezogener Daten",
    );
  });

  it("names a ledger that no table or schema stands for", async () => {
    installKernel(() =>
      json({
        plugins: [leftover({ plugin_id: "@idaria/l", ledger: true })],
        unknown_namespaces: [],
      }),
    );
    const view = await mount(createElement(PluginDataScreen));
    expect(view.textContent).toContain("Migrations-Ledger");
  });
});
