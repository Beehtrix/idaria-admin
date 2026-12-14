/**
 * ADR 0424 — the access section of the plugin page writes the complete set
 * of bindings with the revision of its view, and a stale view is refused
 * and reloaded rather than overwriting a change made elsewhere.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import de from "../../../messages/de/plugins.json";
import { AccessScopesPane } from "./access-scopes-pane";

type Stored = {
  bindings: Record<string, string[]>;
  revision: string;
  unreadable?: boolean;
  /** No store for bindings on this instance (no database). */
  unavailable?: boolean;
  declared?: boolean;
  /** A kernel before ADR 0424: no access-scope fields at all. */
  older?: boolean;
  orphaned?: { scope: string; principals: string[] }[];
  /** The other half of the consent surface (the grants pane's). */
  publicPaths?: string[];
  failGet?: boolean;
};

const DECLARED = [
  {
    id: "hr.absences",
    label: { en: "Absences", de: "Abwesenheiten" },
    reason: { en: "Who is absent.", de: "Wer abwesend ist." },
  },
  { id: "hr.payroll", label: { en: "Payroll" }, reason: { en: "Pay slips." } },
];

const PEOPLE = [
  { id: "d1", displayName: "Mara Köhler", mail: "Mara@x.de", upn: null },
  { id: "d2", displayName: "Mark Bauer", mail: "mark@x.de", upn: null },
];

function grantsView(stored: Stored) {
  const declared = stored.declared === false ? [] : DECLARED;
  const base = {
    id: "p",
    declared: { sql: null, public_paths: ["/a"], optional_requires: [] },
    granted: {
      sql: false,
      sql_ledger: null,
      public_paths: stored.publicPaths ?? [],
    },
    state: "active",
    missing: [],
    orphaned_public_paths: [],
    last_activation_error: null,
    last_activation_error_at: null,
    revision: stored.revision,
  };
  if (stored.older) return base;
  return {
    ...base,
    declared: { ...base.declared, access_scopes: declared },
    granted: {
      ...base.granted,
      access_scopes:
        stored.unreadable || stored.unavailable
          ? []
          : declared.map((scope) => ({
              scope: scope.id,
              principals: stored.bindings[scope.id] ?? [],
            })),
    },
    orphaned_access_scopes:
      stored.unreadable || stored.unavailable ? [] : (stored.orphaned ?? []),
    ...(stored.unreadable ? { access_scopes_unreadable: true } : {}),
    ...(stored.unavailable ? { access_scopes_unavailable: true } : {}),
  };
}

function installKernel(stored: Stored) {
  const puts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      const url = String(input);
      if (url.includes("/groups")) {
        return json({
          groups: [
            {
              key: "hr",
              label: "Personal",
              description: null,
              scope: null,
              members: [],
            },
          ],
        });
      }
      if (url.includes("/admin/directory")) {
        return json({ people: PEOPLE, total: PEOPLE.length });
      }
      if ((init?.method ?? "GET") === "GET") {
        if (stored.failGet) {
          return json({ code: "internal", message: "down" }, 500);
        }
        return json(grantsView(stored));
      }
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      puts.push(body);
      if (body["expected_revision"] !== stored.revision) {
        return json(
          { code: "runtime.grants_revision_conflict", message: "stale" },
          409,
        );
      }
      stored.bindings = body["access_scopes"] as Record<string, string[]>;
      stored.orphaned = [];
      stored.revision = `${stored.revision}+`;
      return json(grantsView(stored));
    }),
  );
  return puts;
}

const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { plugins: de },
  onError: () => undefined,
  children: null,
};

let root: Root;
let container: HTMLElement;

async function settle() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

type Props = { onSaved: () => void; expected?: boolean; refresh?: number };

function element({ onSaved, expected = true, refresh = 0 }: Props) {
  return createElement(
    NextIntlClientProvider,
    INTL,
    createElement(AccessScopesPane, {
      pluginId: "p",
      expected,
      refresh,
      onSaved,
    }),
  );
}

async function render(props: Props) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(element(props)));
  await settle();
}

/** The grants pane saved: the detail screen bumps `refresh`. */
async function rerender(props: Props) {
  await act(async () => root.render(element(props)));
  await settle();
}

function button(name: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (b) =>
      b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
  if (!found) throw new Error(`no button ${name}`);
  return found;
}

function hasButton(name: string): boolean {
  return [...container.querySelectorAll("button")].some(
    (b) =>
      b.textContent?.trim() === name || b.getAttribute("aria-label") === name,
  );
}

/** Types into a React-controlled input. */
async function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("AccessScopesPane", () => {
  it("shows each scope with its people and groups, empty as admins only", async () => {
    installKernel({
      bindings: { "hr.absences": ["group:hr", "user:a@x.de"] },
      revision: "r1",
    });
    await render({ onSaved: vi.fn() });
    const text = container.textContent ?? "";
    expect(text).toContain(de.access_scope.title);
    expect(text).toContain("Abwesenheiten");
    expect(text).toContain("Wer abwesend ist.");
    // No German text: English is the fallback.
    expect(text).toContain("Payroll");
    expect(text).toContain("Personal");
    expect(text).toContain("a@x.de");
    expect(text).toContain(de.access_scope.admins_only);
    expect(text).toContain(de.access_scope.admins_hint);
    expect(button(de.access_scope.save).disabled).toBe(true);
  });

  it("saves the complete set with the revision of its view", async () => {
    const stored = {
      bindings: { "hr.absences": ["group:hr", "user:a@x.de"] },
      revision: "r1",
    };
    const puts = installKernel(stored);
    const onSaved = vi.fn();
    await render({ onSaved });

    await act(async () => button("group:hr entfernen").click());
    expect(container.textContent).toContain(de.access_scope.unsaved);
    await act(async () => button(de.access_scope.save).click());
    await settle();

    expect(puts).toEqual([
      {
        access_scopes: { "hr.absences": ["user:a@x.de"], "hr.payroll": [] },
        expected_revision: "r1",
      },
    ]);
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(de.grant.saved);
  });

  it("shows the stored state after a change made elsewhere", async () => {
    const stored = {
      bindings: { "hr.absences": ["group:hr", "user:a@x.de"] },
      revision: "r1",
    };
    const puts = installKernel(stored);
    const onSaved = vi.fn();
    await render({ onSaved });

    // Changed in another tab after this view loaded.
    stored.bindings = { "hr.absences": ["group:hr"] };
    stored.revision = "r2";

    await act(async () => button("group:hr entfernen").click());
    await act(async () => button(de.access_scope.save).click());
    await settle();

    expect(puts).toHaveLength(1);
    expect(stored.bindings).toEqual({ "hr.absences": ["group:hr"] });
    expect(container.textContent).toContain(de.grant.conflict_title);
    expect(container.textContent).not.toContain(de.access_scope.save_failed);
    expect(container.textContent).not.toContain("a@x.de");
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("says so when the reload after a refused save fails", async () => {
    const stored: Stored = {
      bindings: { "hr.absences": ["group:hr"] },
      revision: "r1",
    };
    installKernel(stored);
    await render({ onSaved: vi.fn() });

    stored.revision = "r2";
    stored.failGet = true;
    await act(async () => button("group:hr entfernen").click());
    await act(async () => button(de.access_scope.save).click());
    await settle();

    expect(container.textContent).toContain(de.access_scope.reload_failed);
  });

  it("changes nothing on bindings it could not read", async () => {
    installKernel({ bindings: {}, revision: "r1", unreadable: true });
    await render({ onSaved: vi.fn() });
    expect(container.textContent).toContain(de.access_scope.unreadable_title);
    expect(container.textContent).not.toContain(de.access_scope.admins_only);
    expect(hasButton(de.access_scope.add)).toBe(false);
    expect(button(de.access_scope.save).disabled).toBe(true);
  });

  it("binds nothing on an instance that cannot hold bindings", async () => {
    const puts = installKernel({
      bindings: {},
      revision: "r1",
      unavailable: true,
    });
    await render({ onSaved: vi.fn() });
    expect(container.textContent).toContain(de.access_scope.unavailable_title);
    expect(container.textContent).toContain(de.access_scope.admins_only);
    expect(hasButton(de.access_scope.add)).toBe(false);
    expect(button(de.access_scope.save).disabled).toBe(true);
    expect(puts).toEqual([]);
  });

  it("shows orphaned bindings and drops them with the next save", async () => {
    const puts = installKernel({
      bindings: {},
      revision: "r1",
      orphaned: [{ scope: "hr.old", principals: ["group:hr"] }],
    });
    await render({ onSaved: vi.fn() });
    expect(container.textContent).toContain("hr.old");
    expect(container.textContent).toContain(
      de.access_scope.orphan_removed_by_save,
    );

    await act(async () => button(de.access_scope.save).click());
    await settle();
    expect(puts).toEqual([
      {
        access_scopes: { "hr.absences": [], "hr.payroll": [] },
        expected_revision: "r1",
      },
    ]);
    expect(container.textContent).not.toContain("hr.old");
  });

  it("shows nothing for a plugin without scopes", async () => {
    installKernel({ bindings: {}, revision: "r1", declared: false });
    await render({ onSaved: vi.fn(), expected: false });
    expect(container.textContent).toBe("");
  });

  it("shows nothing on a kernel without access scopes", async () => {
    installKernel({ bindings: {}, revision: "r1", older: true });
    await render({ onSaved: vi.fn() });
    expect(container.textContent).toBe("");
  });

  it("says so when the plugin declares scopes and the view cannot be read", async () => {
    installKernel({ bindings: {}, revision: "r1", failGet: true });
    await render({ onSaved: vi.fn() });
    expect(container.textContent).toContain(de.access_scope.load_failed);
  });
});

describe("AccessScopesPane after the grants pane saved", () => {
  it("keeps its edits when only the other half changed", async () => {
    const stored: Stored = {
      bindings: { "hr.absences": ["group:hr", "user:a@x.de"] },
      revision: "r1",
    };
    const puts = installKernel(stored);
    await render({ onSaved: vi.fn() });
    await act(async () => button("group:hr entfernen").click());

    // The grants pane granted a public path: the revision moved.
    stored.publicPaths = ["/a"];
    stored.revision = "r2";
    await rerender({ onSaved: vi.fn(), refresh: 1 });

    expect(container.textContent).not.toContain(de.grant.conflict_title);
    expect(container.textContent).toContain(de.access_scope.unsaved);
    await act(async () => button(de.access_scope.save).click());
    await settle();
    expect(puts).toEqual([
      {
        access_scopes: { "hr.absences": ["user:a@x.de"], "hr.payroll": [] },
        expected_revision: "r2",
      },
    ]);
  });

  it("drops its edits with a notice when its own half changed too", async () => {
    const stored: Stored = {
      bindings: { "hr.absences": ["group:hr", "user:a@x.de"] },
      revision: "r1",
    };
    const puts = installKernel(stored);
    await render({ onSaved: vi.fn() });
    await act(async () => button("group:hr entfernen").click());

    // Another tab bound someone; then the grants pane here saved.
    stored.bindings = {
      "hr.absences": ["group:hr", "user:a@x.de", "user:c@x.de"],
    };
    stored.publicPaths = ["/a"];
    stored.revision = "r2";
    await rerender({ onSaved: vi.fn(), refresh: 1 });

    expect(container.textContent).toContain(de.grant.conflict_title);
    expect(container.textContent).toContain("c@x.de");
    expect(hasButton("group:hr entfernen")).toBe(true);
    expect(button(de.access_scope.save).disabled).toBe(true);
    expect(puts).toEqual([]);
  });

  it("shows the new state when it had no edits", async () => {
    const stored: Stored = {
      bindings: { "hr.absences": ["group:hr"] },
      revision: "r1",
    };
    installKernel(stored);
    await render({ onSaved: vi.fn() });

    stored.bindings = { "hr.absences": ["group:hr", "user:c@x.de"] };
    stored.revision = "r2";
    await rerender({ onSaved: vi.fn(), refresh: 1 });

    expect(container.textContent).toContain("c@x.de");
    expect(container.textContent).not.toContain(de.grant.conflict_title);
  });
});

describe("AccessScopesPane adding people", () => {
  it("adds a directory person by e-mail and hides who is bound", async () => {
    const puts = installKernel({
      bindings: { "hr.absences": ["user:mark@x.de"] },
      revision: "r1",
    });
    await render({ onSaved: vi.fn() });
    await act(async () => button(de.access_scope.add).click());
    await settle();

    const search =
      container.querySelector<HTMLInputElement>('[role="combobox"]');
    if (!search) throw new Error("no person search");
    await type(search, "Ma");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    await settle();

    // Only the person search's list; the group choice has options too.
    const list = document.getElementById(
      search.getAttribute("aria-controls") ?? "",
    );
    const options = [...(list?.querySelectorAll('[role="option"]') ?? [])];
    expect(options.map((o) => o.textContent)).toEqual(["Mara KöhlerMara@x.de"]);
    await act(async () => (options[0] as HTMLElement).click());
    await act(async () => button(de.access_scope.save).click());
    await settle();

    expect(puts[0]?.["access_scopes"]).toEqual({
      "hr.absences": ["user:mara@x.de", "user:mark@x.de"],
      "hr.payroll": [],
    });
  });

  it("takes a typed reference for a person outside the directory", async () => {
    const puts = installKernel({ bindings: {}, revision: "r1" });
    await render({ onSaved: vi.fn() });
    await act(async () => button(de.access_scope.add).click());
    await act(async () => button(de.access_scope.reference_open).click());

    const field = [...container.querySelectorAll("input")].find(
      (input) => input.placeholder === de.access_scope.person_placeholder,
    );
    if (!field) throw new Error("no reference field");
    await type(field, "user:telegram:42");
    await act(async () => {
      field.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    await act(async () => button(de.access_scope.save).click());
    await settle();

    expect(puts[0]?.["access_scopes"]).toEqual({
      "hr.absences": ["user:telegram:42"],
      "hr.payroll": [],
    });
  });
});

describe("AccessScopesPane reads that answer late", () => {
  it("drops a refresh that answers after its own save", async () => {
    const stored: Stored = {
      bindings: { "hr.absences": ["group:hr", "user:a@x.de"] },
      revision: "r1",
    };
    installKernel(stored);
    await render({ onSaved: vi.fn() });

    const kernel = globalThis.fetch;
    let answer: (value: Response) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) =>
        (init?.method ?? "GET") === "GET" && String(input).includes("/grants")
          ? new Promise<Response>((resolve) => {
              answer = resolve;
            })
          : kernel(input, init),
      ),
    );
    await act(async () =>
      root.render(element({ onSaved: vi.fn(), refresh: 1 })),
    );
    const late = new Response(JSON.stringify(grantsView(stored)), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

    await act(async () => button("group:hr entfernen").click());
    await act(async () => button(de.access_scope.save).click());
    await settle();
    expect(stored.bindings["hr.absences"]).toEqual(["user:a@x.de"]);

    await act(async () => answer(late));
    await settle();
    expect(hasButton("group:hr entfernen")).toBe(false);
    expect(container.textContent).not.toContain(de.grant.conflict_title);
  });
});
