/**
 * #129 — the recovery dialog waits for the chat deletion it asked for, so a
 * later reset cannot race another chat's agent selection.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import globalDe from "../../../messages/de/global.json";
import de from "../../../messages/de/workbench.json";
import { AgentRecovery } from "./agent-recovery";

const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { workbench: de, global: globalDe },
  onError: () => undefined,
  children: null,
};

let root: Root;
let container: HTMLDivElement;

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

async function settle() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

function buttonIn(parent: ParentNode, label: string): HTMLButtonElement {
  const found = [...parent.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

async function openDialog(onDelete: () => Promise<unknown>) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        NextIntlClientProvider,
        INTL,
        createElement(AgentRecovery, {
          sessionId: "s1",
          slug: "gone",
          replaced: false,
          onRecovered: () => undefined,
          onDelete,
        }),
      ),
    );
  });
  await act(async () => buttonIn(container, de.session.delete).click());
  await settle();
  const dialog = document.body.querySelector("dialog[open]");
  if (!dialog) throw new Error("dialog did not open");
  return dialog;
}

beforeEach(() => {
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({
        matches: true,
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  );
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

describe("AgentRecovery deletion", () => {
  it("keeps the confirmation open until the deletion finishes", async () => {
    let finish!: (value: boolean) => void;
    const onDelete = vi.fn(
      () => new Promise<boolean>((resolve) => (finish = resolve)),
    );
    const dialog = await openDialog(onDelete);

    await act(async () => buttonIn(dialog, de.session.delete).click());
    await settle();

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(document.body.querySelector("dialog[open]")).toBeDefined();

    await act(async () => finish(true));
    await settle();

    expect(document.body.querySelector("dialog[open]")).toBeNull();
  });

  it("keeps the dialog open when the deletion rejects", async () => {
    const onDelete = vi.fn(() => Promise.reject(new Error("delete refused")));
    const dialog = await openDialog(onDelete);

    await act(async () => buttonIn(dialog, de.session.delete).click());
    await settle();

    expect(document.body.querySelector("dialog[open]")).toBeDefined();
    expect(dialog.textContent).toContain("delete refused");
  });
});
