/**
 * #2574 (ADR 0425, D6) — the detail of an uninstalled plugin's data: the
 * selection re-reads the preview, the delete waits for the typed id, and a
 * refusal is shown in the administrator's words, never the server's.
 */
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import de from "../../../../messages/de/plugin_data.json";
import { PluginDataDetail } from "./plugin-data-detail";
import { inventory } from "./test-inventory";
import {
  type Call,
  click,
  installKernel,
  json,
  mount,
  settle,
  type,
  unmount,
} from "./test-render";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/capabilities/plugin-data/p",
}));

const ID = "@idaria/p";

function includeOf(url: string): string[] {
  const raw = new URL(url, "http://x").searchParams.get("include");
  return raw ? raw.split(",") : [];
}

function previewFor(include: string[]) {
  return {
    inventory: inventory({
      plugin_id: ID,
      relations: [
        {
          name: "plg_p_a",
          kind: "table",
          rows: 12,
          estimated: false,
          evidence: "ledger",
        },
      ],
      unattributed: [
        {
          name: "plg_p_old",
          kind: "table",
          rows: 3000,
          estimated: true,
          also_prefix_of: [],
        },
      ],
      contested: [
        {
          name: "shared_t",
          kind: "table",
          reason: "claimed",
          claimed_by: ["@idaria/q"],
        },
      ],
      include,
    }),
    previewToken: `tok:${include.join(",")}`,
    previewExpiresAt: "2026-12-08T12:10:00.000Z",
  };
}

type Purge = (call: Call) => Response;

function kernel(purge: Purge) {
  return installKernel((call) =>
    call.method === "DELETE"
      ? purge(call)
      : json(previewFor(includeOf(call.url))),
  );
}

const RESULT = {
  plugin_id: ID,
  dropped: ["plg_p_a", "plg_p_old"],
  emptied_kernel_tables: [],
  blueprint_dropped: false,
  memory: { deleted: [], failed: ["/memories/agents/p"] },
  objects: { deleted: 0, failed: 0, not_deleted: 0, skipped: 2 },
};

function confirmInput(scope: HTMLElement): HTMLInputElement {
  const input = scope.querySelector<HTMLInputElement>(
    'input[type="text"], input:not([type])',
  );
  if (!input) throw new Error("no confirm input");
  return input;
}

function deleteButton(scope: HTMLElement): HTMLButtonElement {
  const found = [...scope.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === de.delete.action,
  );
  if (!found) throw new Error("no delete button");
  return found;
}

function selectBox(scope: HTMLElement, name: string): HTMLInputElement {
  const label = de.unattributed.select.replace("{name}", name);
  const box = scope.querySelector<HTMLInputElement>(
    `input[type="checkbox"][aria-label="${label}"]`,
  );
  if (!box) throw new Error(`no checkbox for ${name}`);
  return box;
}

afterEach(unmount);

describe("PluginDataDetail", () => {
  it("keeps unattributed tables out until they are checked, and re-reads the preview", async () => {
    const calls = kernel(() => json(RESULT));
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));

    expect(calls).toHaveLength(1);
    expect(includeOf(calls[0]!.url)).toEqual([]);
    const box = selectBox(view, "plg_p_old");
    expect(box.checked).toBe(false);
    expect(view.textContent).toContain("≈ 3.000");
    // Contested names are listed, never selectable.
    expect(view.textContent).toContain("shared_t");
    expect(
      view.querySelector(
        `input[aria-label="${de.unattributed.select.replace("{name}", "shared_t")}"]`,
      ),
    ).toBeNull();

    await click(box);
    expect(calls).toHaveLength(2);
    expect(includeOf(calls[1]!.url)).toEqual(["plg_p_old"]);
    expect(selectBox(view, "plg_p_old").checked).toBe(true);
  });

  it("enables the delete only for the exact id and sends the token of the selection", async () => {
    const calls = kernel(() => json(RESULT));
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    await click(selectBox(view, "plg_p_old"));

    expect(deleteButton(view).disabled).toBe(true);
    await type(confirmInput(view), "@idaria/P");
    expect(deleteButton(view).disabled).toBe(true);
    await type(confirmInput(view), ID);
    expect(deleteButton(view).disabled).toBe(false);

    await click(deleteButton(view));
    const purge = calls.find((c) => c.method === "DELETE");
    expect(purge?.body).toEqual({
      confirm: ID,
      previewToken: "tok:plg_p_old",
      include: ["plg_p_old"],
    });
    expect(view.textContent).toContain(de.result.title);
    expect(view.textContent).toContain(de.result.partial_title);
    expect(view.textContent).toContain("/memories/agents/p");
    expect(view.textContent).toContain(
      "2 Dateianhänge bleiben, weil sie noch verwendet werden",
    );
  });

  it("shows a refusal in its own words and offers a fresh preview", async () => {
    const calls = kernel(() =>
      json(
        {
          code: "plugin_data.inventory_changed",
          message: "SECRET SERVER TEXT",
        },
        409,
      ),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    await type(confirmInput(view), ID);
    await click(deleteButton(view));

    expect(view.textContent).toContain(de.error.inventory_changed);
    expect(view.textContent).not.toContain("SECRET SERVER TEXT");
    const reads = calls.filter((c) => c.method === "GET").length;
    const reload = [...view.querySelectorAll("button, a")].find(
      (b) => b.textContent?.trim() === de.delete.reload,
    ) as HTMLElement | undefined;
    expect(reload).toBeDefined();
    await click(reload!);
    await settle();
    expect(calls.filter((c) => c.method === "GET").length).toBe(reads + 1);
    expect(view.textContent).not.toContain(de.error.inventory_changed);
  });

  it("never claims nothing was deleted when the outcome is unknown", async () => {
    kernel(() =>
      json({ code: "plugin_data.outcome_unknown", message: "x" }, 500),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    await type(confirmInput(view), ID);
    await click(deleteButton(view));
    expect(view.textContent).toContain(de.error.outcome_unknown);
    expect(view.textContent).toContain(de.todo.outcome_unknown);
  });

  it("names the 503 known_ids_incomplete and offers a fresh preview", async () => {
    const calls = kernel(() =>
      json({ code: "plugin_data.known_ids_incomplete", message: "raw" }, 503),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    await type(confirmInput(view), ID);
    await click(deleteButton(view));
    expect(view.textContent).toContain(de.error.known_ids_incomplete);
    expect(view.textContent).not.toContain("raw");
    const reads = calls.filter((c) => c.method === "GET").length;
    const reload = [...view.querySelectorAll("button, a")].find(
      (b) => b.textContent?.trim() === de.delete.reload,
    ) as HTMLElement | undefined;
    expect(reload).toBeDefined();
    await click(reload!);
    await settle();
    expect(calls.filter((c) => c.method === "GET").length).toBe(reads + 1);
  });

  it("gives an unknown code the generic text", async () => {
    kernel(() =>
      json({ code: "plugin_data.something_new", message: "raw" }, 500),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    await type(confirmInput(view), ID);
    await click(deleteButton(view));
    expect(view.textContent).toContain(de.error.generic);
    expect(view.textContent).not.toContain("raw");
  });

  it("lists tables outside the prefix as selectable and explains contested ones", async () => {
    const calls = installKernel((call) =>
      json({
        ...previewFor(includeOf(call.url)),
        inventory: {
          ...previewFor(includeOf(call.url)).inventory,
          named_outside_prefix: [
            {
              name: "teams_question_cards",
              kind: "table",
              rows: 4,
              estimated: false,
              also_prefix_of: [],
            },
          ],
          contested: [
            {
              name: "plg_q_x",
              kind: "table",
              reason: "installed_prefix",
              claimed_by: ["@idaria/q"],
            },
          ],
        },
      }),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    expect(view.textContent).toContain(de.outside_prefix.title);
    expect(view.textContent).toContain(
      "Passt zum Präfix des installierten Plugins @idaria/q",
    );
    const box = view.querySelector<HTMLInputElement>(
      `input[aria-label="${de.outside_prefix.select.replace("{name}", "teams_question_cards")}"]`,
    );
    expect(box?.checked).toBe(false);
    await click(box!);
    expect(includeOf(calls.at(-1)!.url)).toEqual(["teams_question_cards"]);
  });

  it("blocks the delete while not every plugin could be read", async () => {
    installKernel((call) =>
      json({
        ...previewFor(includeOf(call.url)),
        inventory: {
          ...previewFor(includeOf(call.url)).inventory,
          known_ids_incomplete: true,
          warnings: [{ code: "known_ids_incomplete" }],
        },
      }),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    expect(view.textContent).toContain(de.warning.known_ids_incomplete);
    expect(
      view.textContent?.split(de.warning.known_ids_incomplete).length,
    ).toBe(2);
    await type(confirmInput(view), ID);
    expect(deleteButton(view).disabled).toBe(true);
    expect(view.textContent).toContain(de.delete.blocked_incomplete);
  });

  it("names the 409 declarations_pending and offers a fresh preview", async () => {
    kernel(() =>
      json({ code: "plugin_data.declarations_pending", message: "raw" }, 409),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    await type(confirmInput(view), ID);
    await click(deleteButton(view));
    expect(view.textContent).toContain(de.error.declarations_pending);
    expect(view.textContent).toContain(de.todo.declarations_pending);
    expect(view.textContent).not.toContain("raw");
    const reload = [...view.querySelectorAll("button, a")].find(
      (b) => b.textContent?.trim() === de.delete.reload,
    );
    expect(reload).toBeDefined();
  });

  it("shows declaration evidence, claimants in mono and the stored declaration", async () => {
    installKernel((call) =>
      json({
        ...previewFor(includeOf(call.url)),
        inventory: {
          ...previewFor(includeOf(call.url)).inventory,
          relations: [
            {
              name: "plg_p_people",
              kind: "table",
              rows: 2,
              estimated: false,
              evidence: "declaration",
            },
          ],
          named_outside_prefix: [
            {
              name: "shared_people",
              kind: "table",
              rows: 1,
              estimated: false,
              also_prefix_of: [],
              evidence: "declaration",
            },
          ],
          contested: [
            {
              name: "plg_p_x_votes",
              kind: "table",
              reason: "foreign_prefix",
              claimed_by: ["@idaria/p-x"],
            },
          ],
          person_data_declarations: 3,
        },
      }),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    expect(view.textContent).toContain(de.relations.evidence_declaration);
    expect(view.textContent).toContain(
      de.unattributed.evidence.replace(
        "{evidence}",
        de.relations.evidence_declaration,
      ),
    );
    const claimant = [...view.querySelectorAll("code")].find(
      (c) => c.textContent === "@idaria/p-x",
    );
    expect(claimant).toBeDefined();
    expect(view.textContent).toContain(de.declarations.title);
    expect(view.textContent).toContain("3 gespeicherte Einträge");
  });

  it("blocks the delete while the newest declaration is not stored", async () => {
    const calls = installKernel((call) =>
      json({
        ...previewFor(includeOf(call.url)),
        inventory: {
          ...previewFor(includeOf(call.url)).inventory,
          warnings: [{ code: "declarations_pending" }],
        },
      }),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    expect(view.textContent).toContain(de.warning.declarations_pending);
    await type(confirmInput(view), ID);
    expect(deleteButton(view).disabled).toBe(true);
    expect(view.textContent).toContain(de.delete.blocked_declarations);
    const reads = calls.filter((c) => c.method === "GET").length;
    const reload = [...view.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === de.delete.reload,
    );
    expect(reload).toBeDefined();
    await click(reload!);
    await settle();
    expect(calls.filter((c) => c.method === "GET").length).toBe(reads + 1);
  });

  it("offers no delete for an installed plugin", async () => {
    installKernel(() =>
      json({ inventory: { ...previewFor([]).inventory, installed: true } }),
    );
    const view = await mount(createElement(PluginDataDetail, { pluginId: ID }));
    expect(view.textContent).toContain(de.detail.installed_title);
    expect(view.textContent).not.toContain(de.delete.action);
  });
});
