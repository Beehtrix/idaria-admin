/**
 * WUI-30 / CON-15 — approving or rejecting a pending template names the
 * version shown on its card, so a version published meanwhile is refused.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ConductorTemplate } from "@/lib/core/api";
import type { Resource } from "@/lib/use-resource";

import globalDe from "../../../messages/de/global.json";
import de from "../../../messages/de/workflows.json";
import { TemplateGallery } from "./template-gallery";

const TEMPLATE = {
  id: "belege",
  name: "Belege",
  description: "Belege einsammeln",
  useCase: "finance",
  defaultSlug: "belege",
  source: "user",
  status: "pending",
  createdBy: "someone-else",
  version: 3,
  latestVersion: 3,
  graph: { steps: [], transitions: [], triggers: [] },
  slots: {},
} as unknown as ConductorTemplate;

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
const bodies: { url: string; body: unknown }[] = [];

beforeEach(() => {
  bodies.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      bodies.push({
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return new Response(JSON.stringify({ template: null }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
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
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function clickReview(label: string) {
  const templates: Resource<{ templates: ConductorTemplate[] }> = {
    data: { templates: [TEMPLATE] },
    error: undefined,
    loading: false,
    reload: async () => undefined,
  } as unknown as Resource<{ templates: ConductorTemplate[] }>;
  await act(async () => {
    root.render(
      createElement(
        NextIntlClientProvider,
        INTL,
        createElement(TemplateGallery, {
          templates,
          viewer: "me",
          onUse: () => undefined,
        }),
      ),
    );
  });
  const button = [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!button) throw new Error(`no button ${label}`);
  await act(async () => {
    button.click();
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe("template review sends the version on the card", () => {
  it("approves version 3", async () => {
    await clickReview(de.template.approve);
    const call = bodies.find((entry) => entry.url.endsWith("/approve"));
    expect(call?.body).toEqual({ reviewedVersion: 3 });
  });

  it("rejects version 3", async () => {
    await clickReview(de.template.reject);
    const call = bodies.find((entry) => entry.url.endsWith("/reject"));
    expect(call?.body).toEqual({ reviewedVersion: 3 });
  });
});
