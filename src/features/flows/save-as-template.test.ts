/**
 * WUI-30 — a template whose action inputs hold an HTTP(S) URL is published
 * only after the author confirms keeping them.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import globalDe from "../../../messages/de/global.json";
import de from "../../../messages/de/workflows.json";
import { SaveAsTemplate } from "./save-as-template";

const DRAFT = {
  id: "belege",
  name: "Belege",
  description: "Belege einsammeln",
  useCase: "finance",
  defaultSlug: "belege-2",
  graph: {
    entryStepId: "fetch",
    steps: [
      {
        id: "fetch",
        kind: "action",
        actionId: "http.get",
        input: { url: "https://intern.example/api" },
      },
    ],
    transitions: [],
    triggers: [],
  },
  slots: {},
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

// The screen is passed as the third argument of `createElement`, which
// replaces this placeholder.
const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { workflows: de, global: globalDe },
  onError: () => undefined,
  children: null,
};

let root: Root;
let container: HTMLElement;
const calls: { method: string; url: string }[] = [];

function stubKernel(urlInputStepIds: string[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const url = String(input);
      calls.push({ method, url });
      const json = (payload: unknown, status = 200) =>
        new Response(JSON.stringify(payload), {
          status,
          headers: { "content-type": "application/json" },
        });
      if (url.endsWith("/save-as-template")) {
        return json({
          draft: DRAFT,
          sourceWorkflow: { slug: "belege", version: 1 },
          urlInputStepIds,
        });
      }
      return json({ template: { ...DRAFT, version: 1 } }, 201);
    }),
  );
}

beforeEach(() => {
  calls.length = 0;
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

async function settle() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function renderAndPublish() {
  await act(async () => {
    root.render(
      createElement(
        NextIntlClientProvider,
        INTL,
        createElement(SaveAsTemplate, {
          workflowSlug: "belege",
          templates: [],
          viewer: "me",
          viewerPending: false,
          onPublished: () => undefined,
          onCancel: () => undefined,
        }),
      ),
    );
  });
  await settle();
  const publish = [...document.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === de.save_template.publish,
  );
  if (!publish) throw new Error("no publish button");
  await act(async () => publish.click());
  await settle();
}

const created = () =>
  calls.filter((c) => c.method === "POST" && c.url.endsWith("/templates"));

describe("save as template with URL inputs", () => {
  it("asks before publishing kept URLs", async () => {
    stubKernel(["fetch"]);
    await renderAndPublish();
    expect(created()).toHaveLength(0);
    expect(document.body.textContent).toContain(
      de.save_template.url_confirm_acknowledge,
    );
    const box = document.querySelector<HTMLInputElement>(
      "dialog input[type=checkbox]",
    );
    await act(async () => box?.click());
    const confirm = [...document.querySelectorAll("dialog button")].find(
      (b) => b.textContent?.trim() === de.save_template.publish,
    ) as HTMLButtonElement | undefined;
    await act(async () => confirm?.click());
    await settle();
    expect(created()).toHaveLength(1);
  });

  it("publishes at once without URL inputs", async () => {
    stubKernel([]);
    await renderAndPublish();
    expect(created()).toHaveLength(1);
  });
});
