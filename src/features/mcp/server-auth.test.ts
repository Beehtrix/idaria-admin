/**
 * WUI-31 / MCP-27 — under `service` Connect and Disconnect ask first, since
 * they replace or remove the one authorization every caller uses; a binding
 * whose key cannot authenticate reads "Key inactive" (MCP-35).
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Modal } from "@/components/ui/modal";
import type { McpAuthStatus, McpServerNode } from "@/lib/core/agent-builder";
import type { Resource } from "@/lib/use-resource";

import globalDe from "../../../messages/de/global.json";
import de from "../../../messages/de/mcp.json";
import { bindingKeyInactive } from "./mcp-lib";
import { ServerAuth } from "./server-auth";

const SERVER = {
  id: "srv-1",
  name: "Pleo",
  transport: "http",
} as unknown as McpServerNode;

const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { mcp: de, global: globalDe },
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
const calls: string[] = [];

async function settle() {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

function button(label: string, inDialog = false): HTMLButtonElement {
  const scope = inDialog ? "dialog[open] button" : "button";
  const found = [...document.body.querySelectorAll(scope)].find(
    (b) => b.textContent?.trim() === label,
  ) as HTMLButtonElement | undefined;
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

/**
 * Renders the panel; `reloaded` is the status a reload returns (the same one
 * when left out). `"failed"` keeps the old data with an error, like
 * `useResource` after a failed reload. `onClose` wraps it in a modal like the
 * Flows dialog does.
 */
async function render(
  status: Partial<McpAuthStatus>,
  reloaded?: Partial<McpAuthStatus> | "failed",
  onClose?: () => void,
) {
  const draw = (current: Partial<McpAuthStatus>, error?: unknown) => {
    const auth = {
      data: {
        protected: true,
        issuer: "https://login.pleo.io",
        needsClient: false,
        ...current,
      },
      error,
      loading: false,
      reload: async () => {
        await act(async () =>
          reloaded === "failed"
            ? draw(current, new Error("offline"))
            : draw(reloaded ?? current),
        );
      },
    } as unknown as Resource<McpAuthStatus>;
    const panel = createElement(ServerAuth, {
      server: SERVER,
      auth,
      onConnected() {},
    });
    root.render(
      createElement(
        NextIntlClientProvider,
        INTL,
        onClose
          ? createElement(Modal, { open: true, onClose, title: "Flows" }, panel)
          : panel,
      ),
    );
  };
  await act(async () => draw(status));
  await settle();
}

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${String(input)}`);
      return new Response(JSON.stringify({ revocation: "failed" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }),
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

describe("ServerAuth under service", () => {
  it("asks before Disconnect and says the revocation was not confirmed", async () => {
    await render(
      { connected: true, signInMode: "service" },
      { connected: false, signInMode: "service" },
    );
    await act(async () => button(de.button.disconnect).click());
    expect(calls).toEqual([]);
    await act(async () => button(de.button.disconnect, true).click());
    await settle();
    expect(calls).toEqual(["DELETE /bot-api/v1/admin/mcp-servers/srv-1/token"]);
    expect(container.textContent).toContain(de.auth.revocation_failed);
  });

  it("shows no revocation receipt next to a status refreshed as connected", async () => {
    await render({ connected: true, signInMode: "service" });
    await act(async () => button(de.button.disconnect).click());
    await act(async () => button(de.button.disconnect, true).click());
    await settle();
    expect(calls).toEqual(["DELETE /bot-api/v1/admin/mcp-servers/srv-1/token"]);
    expect(container.textContent).not.toContain(de.auth.revocation_failed);
  });

  it("keeps the receipt and calls the status stale when the refresh fails", async () => {
    await render({ connected: true, signInMode: "service" }, "failed");
    await act(async () => button(de.button.disconnect).click());
    await act(async () => button(de.button.disconnect, true).click());
    await settle();
    expect(container.textContent).toContain(de.auth.revocation_failed);
    expect(container.textContent).toContain(de.auth.status_stale);
  });

  it("Escape in the confirm closes only the confirm, not the dialog around it", async () => {
    const onClose = vi.fn();
    await render(
      { connected: true, signInMode: "service" },
      undefined,
      onClose,
    );
    await act(async () => button(de.button.disconnect).click());
    const dialogs = document.querySelectorAll("dialog[open]");
    const inner = dialogs[dialogs.length - 1];
    expect(dialogs.length).toBe(2);
    await act(async () => {
      inner?.dispatchEvent(new Event("cancel", { cancelable: true }));
    });
    await settle();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.querySelectorAll("dialog[open]").length).toBe(1);
  });

  it("asks before Connect", async () => {
    await render({ connected: false, signInMode: "service" });
    await act(async () => button(de.button.connect).click());
    expect(calls).toEqual([]);
    expect(document.body.textContent).toContain(de.auth.shared_connect_body);
  });

  it("asks before Save and connect", async () => {
    await render({
      connected: false,
      needsClient: true,
      signInMode: "service",
    });
    const input = container.querySelector<HTMLInputElement>("input");
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, "client-1");
      input?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button(de.button.save_and_connect).click());
    expect(calls).toEqual([]);
    expect(document.body.textContent).toContain(de.auth.shared_connect_body);
    await act(async () => button(de.button.save_and_connect, true).click());
    await settle();
    expect(calls[0]).toMatch(/^PUT|^POST/);
  });

  it("names why a stored token no longer counts", async () => {
    await render({ connected: false, tokenInvalid: "rejected" });
    expect(container.textContent).toContain(de.auth.token_invalid_rejected);
  });
});

describe("binding key state", () => {
  it("is inactive for a revoked, expired or unknown key", () => {
    expect(bindingKeyInactive({ warnings: [{ code: "key_revoked" }] })).toBe(
      true,
    );
    expect(bindingKeyInactive({ warnings: [{ code: "key_id_unknown" }] })).toBe(
      true,
    );
    expect(
      bindingKeyInactive({ warnings: [{ code: "agent_id_unknown" }] }),
    ).toBe(false);
    expect(bindingKeyInactive({})).toBe(false);
  });
});
