/**
 * #51 — a public path revoked elsewhere between loading the grants panel and
 * saving it does not come back: the save carries the view's revision, the
 * kernel refuses the stale one, and the panel shows the stored state.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import de from "../../../messages/de/plugins.json";
import { GrantsPane } from "./grants-pane";

type Grants = { paths: string[]; revision: string };

function grantsView(grants: Grants) {
  return {
    id: "p",
    declared: { sql: null, public_paths: ["/a", "/b"], optional_requires: [] },
    granted: { sql: false, sql_ledger: null, public_paths: grants.paths },
    state: "active",
    missing: [],
    orphaned_public_paths: [],
    last_activation_error: null,
    last_activation_error_at: null,
    revision: grants.revision,
  };
}

/** The kernel side of idaria#2541: a PUT with a stale revision is a 409. */
function installKernel(stored: Grants) {
  const puts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: string, init?: RequestInit) => {
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        });
      if ((init?.method ?? "GET") === "GET") return json(grantsView(stored));
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      puts.push(body);
      if (body["expected_revision"] !== stored.revision) {
        return json(
          {
            code: "runtime.grants_revision_conflict",
            message: "stale",
            expected_revision: body["expected_revision"],
            current_revision: stored.revision,
          },
          409,
        );
      }
      stored.paths = body["public_paths"] as string[];
      stored.revision = `${stored.revision}+`;
      return json(grantsView(stored));
    }),
  );
  return puts;
}

// The pane is passed as the third argument of `createElement`, which
// replaces this placeholder.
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

async function render(onChanged: () => void) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        NextIntlClientProvider,
        INTL,
        createElement(GrantsPane, { pluginId: "p", onChanged }),
      ),
    );
  });
  await settle();
}

function applyButton(): HTMLButtonElement {
  const button = [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === de.grant.apply,
  );
  if (!button) throw new Error("no apply button");
  return button;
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

describe("GrantsPane on a stale view", () => {
  it("does not grant a path revoked since the view loaded", async () => {
    const stored = { paths: ["/a", "/b"], revision: "r1" };
    const puts = installKernel(stored);
    const onChanged = vi.fn();
    await render(onChanged);

    // Revoked in another tab after this panel loaded.
    stored.paths = ["/a"];
    stored.revision = "r2";

    await act(async () => applyButton().click());
    await settle();

    expect(puts).toEqual([
      { public_paths: ["/a", "/b"], expected_revision: "r1" },
    ]);
    expect(stored.paths).toEqual(["/a"]);
    // Reloaded after the refusal: the page reads the plugin again too.
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(de.grant.conflict_title);
    expect(container.textContent).not.toContain(de.grant.save_failed);

    // The reloaded view saves against the current revision.
    await act(async () => applyButton().click());
    await settle();
    expect(puts[1]).toEqual({ public_paths: ["/a"], expected_revision: "r2" });
    expect(onChanged).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain(de.grant.conflict_title);
  });
});

/**
 * ADR 0424 — the access section saved and the shared revision moved. The
 * pane reads the view again; a revoked path must not come back with the new,
 * valid revision.
 */
describe("GrantsPane after the access section saved", () => {
  function element(refresh: number) {
    return createElement(
      NextIntlClientProvider,
      INTL,
      createElement(GrantsPane, { pluginId: "p", refresh, onChanged: vi.fn() }),
    );
  }

  async function mount() {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(element(0)));
    await settle();
  }

  async function refreshed() {
    await act(async () => root.render(element(1)));
    await settle();
  }

  function pathSwitch(path: string): HTMLButtonElement {
    const found = container.querySelector<HTMLButtonElement>(
      `[role="switch"][aria-label="${path}"]`,
    );
    if (!found) throw new Error(`no switch ${path}`);
    return found;
  }

  it("shows the new state when it had no edits", async () => {
    const stored = { paths: ["/a", "/b"], revision: "r1" };
    const puts = installKernel(stored);
    await mount();

    stored.paths = ["/a"];
    stored.revision = "r2";
    await refreshed();

    await act(async () => applyButton().click());
    await settle();
    expect(puts).toEqual([{ public_paths: ["/a"], expected_revision: "r2" }]);
  });

  it("drops its edits with a notice when its own half changed too", async () => {
    const stored = { paths: ["/a", "/b"], revision: "r1" };
    const puts = installKernel(stored);
    await mount();
    await act(async () => pathSwitch("/a").click());

    // /b revoked in another tab; then the access section here saved.
    stored.paths = ["/a"];
    stored.revision = "r2";
    await refreshed();

    expect(container.textContent).toContain(de.grant.conflict_title);
    expect(pathSwitch("/a").getAttribute("aria-checked")).toBe("true");
    expect(pathSwitch("/b").getAttribute("aria-checked")).toBe("false");
    await act(async () => applyButton().click());
    await settle();
    expect(puts).toEqual([{ public_paths: ["/a"], expected_revision: "r2" }]);
  });

  it("keeps its edits when only the access scopes changed", async () => {
    const stored = { paths: ["/a", "/b"], revision: "r1" };
    const puts = installKernel(stored);
    await mount();
    await act(async () => pathSwitch("/a").click());

    stored.revision = "r2";
    await refreshed();

    expect(container.textContent).not.toContain(de.grant.conflict_title);
    await act(async () => applyButton().click());
    await settle();
    expect(puts).toEqual([{ public_paths: ["/b"], expected_revision: "r2" }]);
  });
});

describe("GrantsPane reads that answer late or fail", () => {
  function element(refresh: number) {
    return createElement(
      NextIntlClientProvider,
      INTL,
      createElement(GrantsPane, { pluginId: "p", refresh, onChanged: vi.fn() }),
    );
  }

  async function mount() {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () => root.render(element(0)));
    await settle();
  }

  function pathSwitch(path: string): HTMLButtonElement {
    const found = container.querySelector<HTMLButtonElement>(
      `[role="switch"][aria-label="${path}"]`,
    );
    if (!found) throw new Error(`no switch ${path}`);
    return found;
  }

  it("drops a refresh that answers after its own save", async () => {
    const stored = { paths: ["/a", "/b"], revision: "r1" };
    installKernel(stored);
    await mount();

    // The refresh asks while the old state is stored and answers late.
    const kernel = globalThis.fetch;
    let answer: (value: Response) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: RequestInit) =>
        (init?.method ?? "GET") === "GET"
          ? new Promise<Response>((resolve) => {
              answer = resolve;
            })
          : kernel(input, init),
      ),
    );
    await act(async () => root.render(element(1)));
    const late = new Response(JSON.stringify(grantsView(stored)), {
      status: 200,
      headers: { "content-type": "application/json" },
    });

    await act(async () => pathSwitch("/a").click());
    await act(async () => applyButton().click());
    await settle();
    expect(stored.paths).toEqual(["/b"]);

    await act(async () => answer(late));
    await settle();
    expect(pathSwitch("/a").getAttribute("aria-checked")).toBe("false");
    expect(container.textContent).not.toContain(de.grant.conflict_title);
  });

  it("says so when the refresh fails, and loads again on request", async () => {
    const stored = { paths: ["/a"], revision: "r1" };
    installKernel(stored);
    await mount();

    const kernel = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 502 })),
    );
    await act(async () => root.render(element(1)));
    await settle();
    expect(container.textContent).toContain(de.grant.refresh_failed_title);

    vi.stubGlobal("fetch", kernel);
    const reload = [...container.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === de.grant.reload,
    );
    await act(async () => reload?.click());
    await settle();
    expect(container.textContent).not.toContain(de.grant.refresh_failed_title);
  });
});

describe("GrantsPane when a refresh overtakes the first load", () => {
  /** The first read never answers; later reads answer with `later`. */
  function stubReads(later: () => Response) {
    let reads = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        reads += 1;
        return reads === 1 ? new Promise<Response>(() => undefined) : later();
      }),
    );
  }

  async function mountRefreshed() {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    await act(async () =>
      root.render(
        createElement(
          NextIntlClientProvider,
          INTL,
          createElement(GrantsPane, {
            pluginId: "p",
            refresh: 1,
            onChanged: vi.fn(),
          }),
        ),
      ),
    );
    await settle();
  }

  it("shows the view the refresh read", async () => {
    stubReads(
      () =>
        new Response(
          JSON.stringify(grantsView({ paths: ["/a"], revision: "r1" })),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    );
    await mountRefreshed();
    expect(
      container.querySelector('[role="switch"][aria-label="/a"]'),
    ).not.toBeNull();
  });

  it("shows the load error with a retry when the refresh fails", async () => {
    stubReads(() => new Response("{}", { status: 502 }));
    await mountRefreshed();
    expect(container.textContent).toContain(de.grant.load_failed);
    expect(container.textContent).not.toContain(de.grant.refresh_failed_title);
  });
});

describe("GrantsPane for a plugin with MCP dependencies only (ADR 0418)", () => {
  it("shows the MCP services instead of nothing to grant", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              ...grantsView({ paths: [], revision: "r1" }),
              declared: {
                sql: null,
                public_paths: [],
                optional_requires: [],
                mcp_dependencies: [{ catalog_id: "pleo", tools: ["a"] }],
              },
              missing: [
                {
                  kind: "mcp_tools",
                  catalog_id: "pleo",
                  server_id: null,
                  tools: ["a"],
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      ),
    );
    await render(() => undefined);
    expect(container.textContent).toContain(de.mcp_dependency.grants_title);
    expect(container.textContent).toContain(de.mcp_dependency.connect);
    expect(container.textContent).not.toContain(de.grant.nothing_declared);
  });
});
