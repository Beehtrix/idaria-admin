/**
 * WUI-26 — choosing `off` sends `shared: true` only after the acknowledgement,
 * and the switch notice shows while `switchedFromOffAt` is set.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import de from "../../../../messages/de/agents.json";
import globalDe from "../../../../messages/de/global.json";
import { MemoryTab } from "./memory-tab";

// jsdom has no modal dialogs; open and close are enough here.
const dialogProto = HTMLDialogElement.prototype as {
  showModal?: () => void;
  close?: () => void;
};
dialogProto.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};
dialogProto.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute("open");
};

// The tab is passed as the third argument of `createElement`, which replaces
// this placeholder.
const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { agents: de, global: globalDe },
  onError: () => undefined,
  children: null,
};

let root: Root;
let container: HTMLElement;
const puts: unknown[] = [];

function stubKernel(switchedFromOffAt: string | null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: string, init?: RequestInit) => {
      if (init?.method === "PUT") puts.push(JSON.parse(String(init.body)));
      return new Response(
        JSON.stringify({
          slug: "mara",
          mode: "members",
          revision: 4,
          modes: ["off", "enforce", "enforce-strict", "members"],
          switchedFromOffAt,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }),
  );
}

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function render() {
  await act(async () => {
    root.render(
      createElement(
        NextIntlClientProvider,
        INTL,
        createElement(MemoryTab, { slug: "mara" }),
      ),
    );
  });
  await settle();
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

beforeEach(() => {
  puts.length = 0;
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("memory tab and the shared agent", () => {
  it("asks before it sends shared: true", async () => {
    stubKernel(null);
    await render();
    const off = document.querySelector<HTMLInputElement>(
      'input[type=radio][value="off"]',
    );
    await act(async () => off?.click());
    await act(async () => button(de.context_memory.save).click());
    expect(puts).toEqual([]);
    const box = document.querySelector<HTMLInputElement>(
      "dialog input[type=checkbox]",
    );
    expect(box).not.toBeNull();
    expect(button(de.context_memory.off_confirm).disabled).toBe(true);
    await act(async () => box?.click());
    expect(button(de.context_memory.off_confirm).disabled).toBe(false);
    await act(async () => button(de.context_memory.off_confirm).click());
    await settle();
    expect(puts).toEqual([{ mode: "off", shared: true, expected_revision: 4 }]);
  });

  it("shows the switch notice while switchedFromOffAt is set", async () => {
    stubKernel("2026-11-02T08:00:00Z");
    await render();
    expect(container.textContent).toContain(de.context_memory.switched_title);
  });
});
