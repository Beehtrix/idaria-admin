/**
 * Core #3058 — the audit egress pane shows the mode the kernel enforces and
 * never offers a choice against a mode it could not read.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import global from "../../../messages/de/global.json";
import plugins from "../../../messages/de/plugins.json";
import { AuditModePane } from "./audit-mode-pane";

const api = vi.hoisted(() => ({
  listInstalledSecretKeys: vi.fn(),
  setAuditMode: vi.fn(),
}));

vi.mock("@/lib/core/api", async (original) => ({
  ...(await original<typeof import("@/lib/core/api")>()),
  ...api,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const Provider = NextIntlClientProvider as unknown as (props: {
  locale: string;
  messages: Record<string, unknown>;
  children?: ReactNode;
}) => ReactNode;

type Props = ComponentProps<typeof AuditModePane>;

let container: HTMLDivElement;
let root: Root;

async function render(props: Props) {
  await act(async () => {
    root.render(
      createElement(
        Provider,
        { locale: "de", messages: { global, plugins } },
        createElement(AuditModePane, props),
      ),
    );
    await Promise.resolve();
  });
}

function radio(value: string): HTMLInputElement {
  const found = container.querySelector<HTMLInputElement>(
    `input[type="radio"][value="${value}"]`,
  );
  if (!found) throw new Error(`no radio ${value}`);
  return found;
}

async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
    await Promise.resolve();
  });
}

function stored(mode?: string) {
  return { config_values: mode ? { audit_mode: mode } : {} };
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  api.listInstalledSecretKeys.mockReset();
  api.setAuditMode.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("AuditModePane", () => {
  it("shows the manifest default while nothing is stored", async () => {
    api.listInstalledSecretKeys.mockResolvedValue(stored());
    await render({ pluginId: "p", declaredDefault: "public-web" });
    expect(radio("public-web").checked).toBe(true);
  });

  it("narrows to single-host with one click from that default", async () => {
    api.listInstalledSecretKeys.mockResolvedValue(stored());
    api.setAuditMode.mockResolvedValue({ id: "p", audit_mode: "single-host" });
    await render({ pluginId: "p", declaredDefault: "public-web" });
    await click(radio("single-host"));
    expect(api.setAuditMode).toHaveBeenCalledWith("p", "single-host");
    expect(radio("single-host").checked).toBe(true);
  });

  it("offers no choice when the stored mode could not be read", async () => {
    api.listInstalledSecretKeys.mockRejectedValue(new Error("down"));
    await render({ pluginId: "p", declaredDefault: "public-web" });
    expect(container.querySelector('input[type="radio"]')).toBeNull();
    expect(api.setAuditMode).not.toHaveBeenCalled();
  });

  it("keeps a saved mode when an older read answers late", async () => {
    api.listInstalledSecretKeys.mockResolvedValueOnce(stored());
    await render({ pluginId: "p", declaredDefault: "public-web" });

    let answerLate: (value: unknown) => void = () => undefined;
    api.listInstalledSecretKeys.mockReturnValueOnce(
      new Promise((resolve) => {
        answerLate = resolve;
      }),
    );
    // A plugin update changes the declared default: the pane reads again.
    await render({ pluginId: "p", declaredDefault: "allowlist" });

    api.setAuditMode.mockResolvedValue({ id: "p", audit_mode: "single-host" });
    await click(radio("single-host"));
    await act(async () => {
      answerLate(stored("public-web"));
      await Promise.resolve();
    });
    expect(radio("single-host").checked).toBe(true);
  });
});
