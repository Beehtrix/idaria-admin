/**
 * #2574 (ADR 0425, D4/D6) — a first SQL grant over old data: the kernel
 * refuses with a summary, the box „Vorhandene Daten übernehmen“ appears
 * unticked, and only a ticked box resends with `adopt_existing_data: true`.
 * Also: the uninstall dialog says what stays.
 */
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { PluginGrantsView } from "@/lib/core/api";

import de from "../../../../messages/de/plugin_data.json";
import pluginsDe from "../../../../messages/de/plugins.json";
import { GrantStep } from "../grant-step";
import { inventory } from "./test-inventory";
import {
  button,
  click,
  installKernel,
  json,
  mount,
  unmount,
} from "./test-render";
import { UninstallDataSummary } from "./uninstall-data-summary";

const GRANTS: PluginGrantsView = {
  id: "p",
  declared: {
    sql: { ledger: "plg_p_ledger" },
    public_paths: [],
    optional_requires: [],
  },
  granted: { sql: false, sql_ledger: null, public_paths: [] },
  state: "inactive",
  missing: [{ kind: "sql", ledger: "plg_p_ledger", existing_data: true }],
  orphaned_public_paths: [],
  last_activation_error: null,
  last_activation_error_at: null,
};

const EXISTING = {
  relations: [{ name: "plg_p_a", kind: "table", rows: 7, estimated: false }],
  blueprint_schema: null,
  blueprint_relations: 0,
  blueprint_roles: [],
  kernel_tables: [],
};

function adoptBox(scope: HTMLElement): HTMLInputElement | undefined {
  return (
    [...scope.querySelectorAll("label")]
      .find((label) => label.textContent?.includes(pluginsDe.grant.adopt))
      ?.querySelector("input") ?? undefined
  );
}

afterEach(unmount);

describe("GrantStep over data of an earlier installation", () => {
  it("asks before adopting and resends with the flag only when ticked", async () => {
    const puts = installKernel((call) => {
      const body = call.body as Record<string, unknown>;
      if (body["adopt_existing_data"] === true) {
        return json({ ...GRANTS, state: "active", missing: [] });
      }
      return json(
        {
          code: "runtime.sql_existing_data",
          message: "raw",
          existing_data: EXISTING,
        },
        409,
      );
    });
    const view = await mount(
      createElement(GrantStep, {
        grants: GRANTS,
        existingData: true,
        onFinish: () => undefined,
      }),
    );
    expect(view.textContent).toContain(pluginsDe.grant.existing_hint);
    expect(adoptBox(view)).toBeUndefined();

    const grant = () => button(view, pluginsDe.grant.grant_and_activate);
    await click(grant());
    expect(puts[0]?.body).toEqual({ sql: true });
    expect(view.textContent).toContain(pluginsDe.grant.existing_title);
    expect(view.textContent).toContain("1 Tabelle mit 7 Zeilen");
    expect(view.textContent).not.toContain(pluginsDe.grant.save_failed);
    expect(adoptBox(view)?.checked).toBe(false);

    // Unticked: the same question again, never an adoption.
    await click(grant());
    expect(puts[1]?.body).toEqual({ sql: true });

    await click(adoptBox(view)!);
    await click(grant());
    expect(puts[2]?.body).toEqual({ sql: true, adopt_existing_data: true });
    expect(view.textContent).toContain(pluginsDe.grant.state_active);
  });
});

describe("UninstallDataSummary", () => {
  it("lists what stays and where to delete it", async () => {
    installKernel(() =>
      json({
        inventory: inventory({
          installed: true,
          relations: [
            {
              name: "plg_p_a",
              kind: "table",
              rows: 5,
              estimated: true,
              evidence: "ledger",
            },
          ],
          memory: [{ path: "/memories/agents/p", kind: "plugin_wide" }],
        }),
      }),
    );
    const view = await mount(
      createElement(UninstallDataSummary, { pluginId: "p" }),
    );
    expect(view.textContent).toContain(de.summary.lead);
    expect(view.textContent).toContain("1 Tabelle mit etwa 5 Zeilen");
    expect(view.textContent).toContain("1 Gedächtnisbereich");
    expect(view.textContent).toContain(de.summary.pointer);
  });

  it("falls back to one neutral line when the inventory cannot be read", async () => {
    installKernel(() =>
      json({ code: "plugin_data.unavailable", message: "raw" }, 503),
    );
    const view = await mount(
      createElement(UninstallDataSummary, { pluginId: "p" }),
    );
    expect(view.textContent).toBe(de.summary.neutral);
  });
});
