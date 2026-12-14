/**
 * WUI-35 / MEM-25 — while a restart is pending the memory-backend page
 * preselects the saved choice (`desired`) and names it apart from the
 * running backend (`current`).
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import globalDe from "../../../messages/de/global.json";
import systemDe from "../../../messages/de/system.json";
import de from "../../../messages/de/system_storage.json";
import { firstEnabled } from "../knowledge/maintenance/issue-parts";
import { StorageScreen } from "./storage-screen";

vi.mock("./memory-purge-section", () => ({ MemoryPurgeSection: () => null }));
vi.mock("./ownerless-memories-section", () => ({
  OwnerlessMemoriesSection: () => null,
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/system/storage",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { system_storage: de, system: systemDe, global: globalDe },
  onError: () => undefined,
  children: null,
};

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            current: "inmemory",
            desired: "postgres",
            envDefault: "inmemory",
            databaseUrlPresent: true,
            restartRequiredToApply: true,
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    ),
  );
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

describe("memory backend with a pending restart", () => {
  it("preselects the saved choice and names both", async () => {
    await act(async () => {
      root.render(
        createElement(
          NextIntlClientProvider,
          INTL,
          createElement(StorageScreen),
        ),
      );
    });
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
    }
    const checked = container.querySelector<HTMLInputElement>(
      "input[type=radio]:checked",
    );
    expect(checked?.value).toBe("postgres");
    expect(container.textContent).toContain(
      `Gespeichert: ${de.choice.postgres}.`,
    );
  });
});

describe("resolution that keeps a missing side", () => {
  it("starts on the first choice that can be made", () => {
    expect(
      firstEnabled([
        {
          value: "keep_a",
          label: "",
          description: "",
          submitLabel: "",
          disabled: true,
        },
        { value: "keep_b", label: "", description: "", submitLabel: "" },
      ]),
    ).toBe("keep_b");
  });
});
