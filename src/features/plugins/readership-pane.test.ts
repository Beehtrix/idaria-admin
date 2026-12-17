/**
 * The readership pane on the plugin page: shows whether the plugin has a
 * discretion readership, declares one (asking first when it lets more through)
 * and removes it.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import global from "../../../messages/de/global.json";
import plugins from "../../../messages/de/plugins.json";
import { ReadershipPane } from "./readership-pane";

const api = vi.hoisted(() => ({
  getReadership: vi.fn(),
  putReadership: vi.fn(),
  deleteReadership: vi.fn(),
}));

vi.mock("./readership", async (original) => ({
  ...(await original<typeof import("./readership")>()),
  ...api,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const Provider = NextIntlClientProvider as unknown as (props: {
  locale: string;
  messages: Record<string, unknown>;
  timeZone: string;
  children?: ReactNode;
}) => ReactNode;

const PLUGIN = "@idaria/plugin-web-search";

let container: HTMLDivElement;
let root: Root;

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function render() {
  await act(async () => {
    root.render(
      createElement(
        Provider,
        {
          locale: "de",
          messages: { global, plugins },
          timeZone: "Europe/Berlin",
        },
        createElement(ReadershipPane, { pluginId: PLUGIN }),
      ),
    );
  });
  await settle();
}

function button(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
  await settle();
}

function radio(value: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(
    `input[type="radio"][value="${value}"]`,
  );
  if (!found) throw new Error(`no radio ${value}`);
  return found;
}

const declared = {
  integration: PLUGIN,
  sensitivity: "internal",
  readers: { kind: "set", ids: [] },
  acceptsSystems: [],
  acceptsClassifications: [],
  updatedBy: "admin@example.org",
  updatedAt: "2026-12-17T10:00:00.000Z",
};

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  api.getReadership.mockReset();
  api.putReadership.mockReset();
  api.deleteReadership.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ReadershipPane", () => {
  it("says what the reader set means and that the plugin is not declared", async () => {
    api.getReadership.mockResolvedValue(null);
    await render();
    const text = container.textContent ?? "";
    expect(text).toContain(plugins.readership.status_undeclared);
    expect(text).toContain(plugins.readership.explain_nobody);
    expect(api.getReadership).toHaveBeenCalledWith(PLUGIN);
  });

  it("declares nobody as readers after asking first", async () => {
    api.getReadership.mockResolvedValueOnce(null);
    api.getReadership.mockResolvedValueOnce(null);
    api.putReadership.mockResolvedValue(undefined);
    api.getReadership.mockResolvedValueOnce(declared);
    await render();
    await click(button(plugins.readership.declare));
    expect(radio("nobody").checked).toBe(true);
    await click(button(plugins.readership.save));
    expect(api.putReadership).not.toHaveBeenCalled();
    await click(button(plugins.readership.confirm_button));
    expect(api.putReadership).toHaveBeenCalledWith(PLUGIN, {
      sensitivity: "internal",
      readers: { kind: "set", ids: [] },
      acceptsSystems: [],
      acceptsClassifications: [],
    });
    const text = container.textContent ?? "";
    expect(text).toContain(plugins.readership.status_declared);
    expect(text).toContain(plugins.readership.readers_nobody);
  });

  it("saves a narrower readership without asking", async () => {
    api.getReadership.mockResolvedValue(declared);
    api.putReadership.mockResolvedValue(undefined);
    await render();
    await click(button(plugins.readership.edit));
    await click(radio("everyone"));
    await click(button(plugins.readership.save));
    expect(api.putReadership).toHaveBeenCalledWith(
      PLUGIN,
      expect.objectContaining({ readers: { kind: "everyone" } }),
    );
  });

  it("refuses specific people without an id before calling the kernel", async () => {
    api.getReadership.mockResolvedValue(declared);
    await render();
    await click(button(plugins.readership.edit));
    await click(radio("people"));
    await click(button(plugins.readership.save));
    expect(container.textContent).toContain(plugins.readership.people_missing);
    expect(api.putReadership).not.toHaveBeenCalled();
  });

  it("asks first when the stored readership changed since loading", async () => {
    api.getReadership.mockResolvedValueOnce(declared);
    api.getReadership.mockResolvedValueOnce({
      ...declared,
      readers: { kind: "everyone" },
    });
    api.putReadership.mockResolvedValue(undefined);
    api.getReadership.mockResolvedValue(declared);
    await render();
    await click(button(plugins.readership.edit));
    await click(radio("restricted"));
    await click(button(plugins.readership.save));
    expect(api.putReadership).not.toHaveBeenCalled();
    expect(container.textContent).toContain(plugins.readership.confirm_body);
  });

  it("removes an internal declaration without asking", async () => {
    api.getReadership.mockResolvedValueOnce(declared);
    api.getReadership.mockResolvedValueOnce(declared);
    api.deleteReadership.mockResolvedValue(undefined);
    api.getReadership.mockResolvedValueOnce(null);
    await render();
    await click(button(plugins.readership.remove));
    expect(api.deleteReadership).toHaveBeenCalledWith(PLUGIN);
    expect(container.textContent).toContain(
      plugins.readership.status_undeclared,
    );
  });

  it("asks first before removing a restricted declaration", async () => {
    const restricted = { ...declared, sensitivity: "restricted" };
    api.getReadership.mockResolvedValueOnce(restricted);
    api.getReadership.mockResolvedValueOnce(restricted);
    api.deleteReadership.mockResolvedValue(undefined);
    api.getReadership.mockResolvedValueOnce(null);
    await render();
    await click(button(plugins.readership.remove));
    expect(api.deleteReadership).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      plugins.readership.confirm_remove_body,
    );
    await click(button(plugins.readership.confirm_remove_button));
    expect(api.deleteReadership).toHaveBeenCalledWith(PLUGIN);
    expect(container.textContent).toContain(
      plugins.readership.status_undeclared,
    );
  });

  it("offers nothing to change when the readership could not be read", async () => {
    api.getReadership.mockRejectedValue(new Error("down"));
    await render();
    expect(
      [...container.querySelectorAll("button")].some(
        (element) => element.textContent?.trim() === plugins.readership.declare,
      ),
    ).toBe(false);
  });
});
