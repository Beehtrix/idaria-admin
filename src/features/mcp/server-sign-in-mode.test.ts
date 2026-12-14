/**
 * #61 — switching a server to `service` sign-in mode asks first (ADR-0208):
 * only the confirmed dialog sends `confirm: true`; cancelling sends nothing;
 * back to per user needs no question. A refusal stays in the dialog; a failed
 * reload after a stored switch is not shown as a failed switch.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { McpServerNode, McpSignInMode } from "@/lib/core/agent-builder";

import globalDe from "../../../messages/de/global.json";
import de from "../../../messages/de/mcp.json";
import { ServerSignInMode } from "./server-auth";

const SERVER = {
  id: "srv-1",
  name: "Pleo",
  transport: "http",
} as unknown as McpServerNode;

type Reply = { status: number; body: unknown } | "network";

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });

/**
 * The kernel side of PUT /sign-in-mode: `service` without confirm is a 409.
 * `reply` overrides the answer to a confirmed or per-user PUT.
 */
function installKernel(reply?: Reply) {
  const puts: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      puts.push(body);
      if (body["signInMode"] === "service" && body["confirm"] !== true) {
        return json({ error: "sign_in_mode_confirmation_required" }, 409);
      }
      if (reply === "network") throw new TypeError("Failed to fetch");
      if (reply) return json(reply.body, reply.status);
      return json({ id: SERVER.id, signInMode: body["signInMode"] });
    }),
  );
  return puts;
}

// The component is passed as the third argument of `createElement`, which
// replaces this placeholder.
const INTL: ComponentProps<typeof NextIntlClientProvider> = {
  locale: "de",
  messages: { mcp: de, global: globalDe },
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

async function render(
  signInMode: McpSignInMode,
  onChanged: () => Promise<void>,
) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        NextIntlClientProvider,
        INTL,
        createElement(ServerSignInMode, {
          server: SERVER,
          signInMode,
          identityResolved: true,
          onChanged,
        }),
      ),
    );
  });
  await settle();
}

/** Buttons live in the container and in the open dialog. */
function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll("button")].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`no button ${label}`);
  return found;
}

function dialog(): HTMLDialogElement | null {
  return document.body.querySelector("dialog[open]");
}

function pressed(label: string): boolean {
  return button(label).getAttribute("aria-pressed") === "true";
}

async function click(label: string) {
  await act(async () => button(label).click());
  await settle();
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

describe("ServerSignInMode", () => {
  it("asks before switching to service and then sends confirm", async () => {
    const puts = installKernel();
    const onChanged = vi.fn(async () => undefined);
    await render("per_user", onChanged);

    await click(de.sign_in_mode.service);
    expect(dialog()?.textContent).toContain(de.confirm.service_text);
    expect(puts).toEqual([]);

    await click(de.button.switch_to_service);
    expect(puts).toEqual([{ signInMode: "service", confirm: true }]);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
  });

  it("sends nothing when the question is cancelled", async () => {
    const puts = installKernel();
    const onChanged = vi.fn(async () => undefined);
    await render("per_user", onChanged);

    await click(de.sign_in_mode.service);
    await click(globalDe.button.cancel);

    expect(dialog()).toBeNull();
    expect(puts).toEqual([]);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("switches back to per user without a question", async () => {
    const puts = installKernel();
    const onChanged = vi.fn(async () => undefined);
    await render("service", onChanged);

    await click(de.sign_in_mode.per_user);

    expect(dialog()).toBeNull();
    expect(puts).toEqual([{ signInMode: "per_user" }]);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it.each<[string, Reply, string | null]>([
    [
      "409",
      { status: 409, body: { error: "sign_in_mode_confirmation_required" } },
      de.error_code.sign_in_mode_confirmation_required.what,
    ],
    [
      "403",
      { status: 403, body: { error: "mcp_server_disabled" } },
      de.error_code.mcp_server_disabled.what,
    ],
    ["500", { status: 500, body: { error: "boom" } }, null],
    ["a network error", "network", null],
  ])(
    "keeps the dialog open with the refusal on %s",
    async (_name, reply, text) => {
      installKernel(reply);
      const onChanged = vi.fn(async () => undefined);
      await render("per_user", onChanged);

      await click(de.sign_in_mode.service);
      await click(de.button.switch_to_service);

      const open = dialog();
      expect(open).not.toBeNull();
      expect(open?.querySelector('[role="alert"]')).not.toBeNull();
      if (text) expect(open?.textContent).toContain(text);
      expect(onChanged).not.toHaveBeenCalled();
      expect(pressed(de.sign_in_mode.per_user)).toBe(true);
    },
  );

  it("closes the dialog when the switch is stored but the reload fails", async () => {
    installKernel();
    const onChanged = vi.fn(async () => {
      throw new Error("reload failed");
    });
    await render("per_user", onChanged);

    await click(de.sign_in_mode.service);
    await click(de.button.switch_to_service);

    expect(dialog()).toBeNull();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(de.sign_in_mode.reload_failed);
  });
});
