/**
 * WUI-21 (ADR 0066) — the plugin UI frame's sandbox is exactly
 * `allow-same-origin allow-scripts allow-forms`: no popups, no top
 * navigation. A change to it must change this test and the rule.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import shellDe from "../../../messages/de/shell.json";
import { PluginUiScreen } from "./plugin-ui-screen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/plugin-ui/pleo",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { shell: shellDe },
  onError: () => undefined,
  children: null,
};

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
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

describe("plugin UI frame", () => {
  it("carries exactly the pinned sandbox", async () => {
    await act(async () => {
      root.render(
        createElement(
          NextIntlClientProvider,
          INTL,
          createElement(PluginUiScreen, { pluginId: "pleo", name: "Pleo" }),
        ),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const frame = container.querySelector("iframe");
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute("sandbox")).toBe(
      "allow-same-origin allow-scripts allow-forms",
    );
  });
});
