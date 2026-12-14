/**
 * K4a — a published workflow that is still off offers its own enable step;
 * one that is on says so.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import globalDe from "../../../messages/de/global.json";
import de from "../../../messages/de/workflows.json";
import { type PublishedWorkflow, PublishState } from "./publish-state";

// The component is passed as the third argument of `createElement`, which
// replaces this placeholder.
const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { workflows: de, global: globalDe },
  onError: () => undefined,
  children: null,
};

let root: Root;
let container: HTMLElement;

function installKernel(status = 204) {
  const calls: { url: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      calls.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return status === 204
        ? new Response(null, { status })
        : new Response(JSON.stringify({ code: "conductor.status_failed" }), {
            status,
            headers: { "content-type": "application/json" },
          });
    }),
  );
  return calls;
}

async function settle() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

async function render(workflow: PublishedWorkflow, onEnabled = vi.fn()) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        NextIntlClientProvider,
        INTL,
        createElement(PublishState, { workflow, onEnabled }),
      ),
    );
  });
  return onEnabled;
}

function enableButton(): HTMLButtonElement | undefined {
  return [...container.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === de.workflow.enable,
  );
}

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const text = (key: string, slug: string) => key.replace("{slug}", slug);

describe("PublishState", () => {
  it("enables a workflow published off", async () => {
    const calls = installKernel();
    const onEnabled = await render({ slug: "belege", status: "disabled" });
    expect(container.textContent).toContain(
      text(de.publish.inactive, "belege"),
    );

    await act(async () => enableButton()?.click());
    await settle();

    expect(calls).toEqual([
      {
        url: "/bot-api/v1/admin/conductors/belege/status",
        body: { status: "enabled" },
      },
    ]);
    expect(onEnabled).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(text(de.publish.enabled, "belege"));
    expect(enableButton()).toBeUndefined();
  });

  it("stays off and says why when enabling fails", async () => {
    installKernel(500);
    const onEnabled = await render({ slug: "belege", status: "disabled" });

    await act(async () => enableButton()?.click());
    await settle();

    expect(onEnabled).not.toHaveBeenCalled();
    expect(container.textContent).toContain(de.publish.enable_failed);
    expect(enableButton()).toBeDefined();
  });

  it("offers nothing for a workflow that is already on", async () => {
    installKernel();
    await render({ slug: "belege", status: "enabled" });
    expect(container.textContent).toContain(text(de.publish.enabled, "belege"));
    expect(enableButton()).toBeUndefined();
  });
});
