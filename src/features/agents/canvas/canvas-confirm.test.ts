/**
 * WUI-14 — on the canvas, removing a channel binding and switching a plugin
 * grant off write nothing until the administrator confirms.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import de from "../../../../messages/de/agent_canvas.json";
import globalDe from "../../../../messages/de/global.json";
import { GrantOff, UnbindBinding } from "./canvas-inspector";

const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { agent_canvas: de, global: globalDe },
  onError: () => undefined,
  children: null,
};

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

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: true,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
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
  vi.unstubAllGlobals();
});

function buttons(label: string): HTMLButtonElement[] {
  return [...document.body.querySelectorAll("button")].filter(
    (b) => b.textContent?.trim() === label,
  );
}

async function confirmFlow(
  element: ReturnType<typeof createElement>,
  label: string,
  write: ReturnType<typeof vi.fn>,
) {
  await act(async () => {
    root.render(createElement(NextIntlClientProvider, INTL, element));
  });
  await act(async () => buttons(label)[0]!.click());
  expect(write).not.toHaveBeenCalled();
  expect(document.body.querySelector("dialog[open]")).not.toBeNull();
  await act(async () => buttons(label).at(-1)!.click());
  expect(write).toHaveBeenCalledTimes(1);
}

describe("canvas writes that remove configuration", () => {
  it("asks before removing a channel binding", async () => {
    const unbind = vi.fn(async () => undefined);
    await confirmFlow(
      createElement(UnbindBinding, {
        chat: "Finanzen",
        agent: "Mira",
        busy: false,
        onConfirm: unbind,
      }),
      de.button.unbind,
      unbind,
    );
  });

  it("asks before switching a grant off", async () => {
    const off = vi.fn(async () => undefined);
    await confirmFlow(
      createElement(GrantOff, {
        plugin: "pleo",
        agent: "Mira",
        busy: false,
        onConfirm: off,
      }),
      de.button.grant_off,
      off,
    );
  });

  it("keeps the confirmation open with the refusal", async () => {
    const off = vi.fn(async () => {
      throw new Error("refused");
    });
    await confirmFlow(
      createElement(GrantOff, {
        plugin: "pleo",
        agent: "Mira",
        busy: false,
        onConfirm: off,
      }),
      de.button.grant_off,
      off,
    );
    expect(document.body.querySelector("dialog[open]")).not.toBeNull();
  });

  it("does not promise a loss for a grant without effect", async () => {
    const off = vi.fn(async () => undefined);
    await act(async () => {
      root.render(
        createElement(
          NextIntlClientProvider,
          INTL,
          createElement(GrantOff, {
            plugin: "pleo",
            agent: "Mira",
            busy: false,
            inactive: true,
            onConfirm: off,
          }),
        ),
      );
    });
    await act(async () => buttons(de.button.grant_off)[0]!.click());
    const text = document.body.querySelector("dialog[open]")?.textContent;
    expect(text).toContain("wirkt derzeit nicht");
    expect(text).not.toContain("scheitern");
  });
});
