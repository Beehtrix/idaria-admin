/**
 * #61 — the chat's MCP card switches a server to `service` only after the
 * same confirmation as the MCP page (ADR-0208); cancelling sends nothing and
 * a refusal stays in the dialog.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import globalDe from "../../../messages/de/global.json";
import mcpDe from "../../../messages/de/mcp.json";
import de from "../../../messages/de/workbench.json";
import { McpAuthCard } from "./mcp-auth-card";

const AUTH = { serverId: "srv-1", server: "Pleo", needsClient: false };

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });

/** Auth status and PUT /sign-in-mode; `refuse` answers every PUT with it. */
function installKernel(refuse?: { status: number; body: unknown }) {
  const puts: Record<string, unknown>[] = [];
  let signInMode = "per_user";
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") {
        return json({ protected: true, connected: true, signInMode });
      }
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      puts.push(body);
      if (refuse) return json(refuse.body, refuse.status);
      if (body["signInMode"] === "service" && body["confirm"] !== true) {
        return json({ error: "sign_in_mode_confirmation_required" }, 409);
      }
      signInMode = String(body["signInMode"]);
      return json({ id: AUTH.serverId, signInMode });
    }),
  );
  return puts;
}

// The card is passed as the third argument of `createElement`, which
// replaces this placeholder.
const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { workbench: de, mcp: mcpDe, global: globalDe },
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

function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

async function click(label: string) {
  await act(async () => button(label).click());
  await settle();
}

function confirmDialog(): HTMLDialogElement | undefined {
  return [...document.body.querySelectorAll("dialog[open]")].find((d) =>
    d.textContent?.includes(mcpDe.confirm.service_text),
  ) as HTMLDialogElement | undefined;
}

async function openCard() {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        NextIntlClientProvider,
        INTL,
        createElement(McpAuthCard, { auth: AUTH }),
      ),
    );
  });
  await click(de.mcp.connect.replace("{server}", AUTH.server));
}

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

beforeEach(() => {
  // Reduced motion: the modal closes without an exit animation.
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

describe("McpAuthCard signInMode", () => {
  it("asks before switching to service and then sends confirm", async () => {
    const puts = installKernel();
    await openCard();

    await click(de.mcp.to_service);
    expect(confirmDialog()).toBeDefined();
    expect(puts).toEqual([]);

    await click(mcpDe.button.switch_to_service);
    expect(puts).toEqual([{ signInMode: "service", confirm: true }]);
    expect(confirmDialog()).toBeUndefined();
    expect(button(de.mcp.to_user)).toBeDefined();
  });

  it("sends nothing when the question is cancelled", async () => {
    const puts = installKernel();
    await openCard();

    await click(de.mcp.to_service);
    await click(globalDe.button.cancel);

    expect(confirmDialog()).toBeUndefined();
    expect(puts).toEqual([]);
    expect(button(de.mcp.to_service)).toBeDefined();
  });

  it("keeps the dialog open with the refusal", async () => {
    installKernel({ status: 403, body: { error: "mcp_server_disabled" } });
    await openCard();

    await click(de.mcp.to_service);
    await click(mcpDe.button.switch_to_service);

    expect(confirmDialog()?.textContent).toContain(
      mcpDe.error_code.mcp_server_disabled.what,
    );
    expect(button(de.mcp.to_service)).toBeDefined();
  });
});
