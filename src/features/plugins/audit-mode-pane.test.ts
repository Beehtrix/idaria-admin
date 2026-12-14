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

  it("offers no choice while a reread after a default change runs", async () => {
    api.listInstalledSecretKeys.mockResolvedValueOnce(stored());
    await render({ pluginId: "p", declaredDefault: "public-web" });

    let answer: (value: unknown) => void = () => undefined;
    api.listInstalledSecretKeys.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    // A plugin update changes the declared default: the pane reads again.
    await render({ pluginId: "p", declaredDefault: "single-host" });
    expect(radio("allowlist").disabled).toBe(true);
    await click(radio("allowlist"));
    expect(api.setAuditMode).not.toHaveBeenCalled();

    await act(async () => {
      answer(stored());
      await Promise.resolve();
    });
    expect(radio("single-host").checked).toBe(true);
    expect(radio("allowlist").disabled).toBe(false);
  });

  it("keeps a saved mode when a read started during the save answers late", async () => {
    api.listInstalledSecretKeys.mockResolvedValueOnce(stored());
    await render({ pluginId: "p", declaredDefault: "public-web" });

    let finishSave: (value: unknown) => void = () => undefined;
    api.setAuditMode.mockReturnValueOnce(
      new Promise((resolve) => {
        finishSave = resolve;
      }),
    );
    await click(radio("single-host"));

    let answerLate: (value: unknown) => void = () => undefined;
    api.listInstalledSecretKeys.mockReturnValueOnce(
      new Promise((resolve) => {
        answerLate = resolve;
      }),
    );
    // The default changes while the PATCH runs; the read predates the write.
    await render({ pluginId: "p", declaredDefault: "allowlist" });
    await act(async () => {
      finishSave({ id: "p", audit_mode: "single-host" });
      await Promise.resolve();
    });
    await act(async () => {
      answerLate(stored());
      await Promise.resolve();
    });
    expect(radio("single-host").checked).toBe(true);
    expect(radio("allowlist").disabled).toBe(false);
  });

  it("reads the mode in force again after a failed save", async () => {
    api.listInstalledSecretKeys.mockResolvedValueOnce(stored());
    await render({ pluginId: "p", declaredDefault: "public-web" });

    api.setAuditMode.mockRejectedValueOnce(new Error("refused"));
    api.listInstalledSecretKeys.mockResolvedValueOnce(stored("allowlist"));
    await click(radio("single-host"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.listInstalledSecretKeys).toHaveBeenCalledTimes(2);
    expect(radio("allowlist").checked).toBe(true);
  });

  it("offers a retry when the read after a failed save fails", async () => {
    api.listInstalledSecretKeys.mockResolvedValueOnce(stored());
    await render({ pluginId: "p", declaredDefault: "public-web" });

    api.setAuditMode.mockRejectedValueOnce(new Error("refused"));
    api.listInstalledSecretKeys.mockRejectedValueOnce(new Error("down"));
    await click(radio("single-host"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('input[type="radio"]')).toBeNull();
  });

  it("stays locked until the newest read answers when the default flips back", async () => {
    api.listInstalledSecretKeys.mockResolvedValueOnce(stored());
    await render({ pluginId: "p", declaredDefault: "single-host" });
    // Widening asks first: a confirmation is open.
    await click(radio("public-web"));
    expect(container.querySelector("button")).not.toBeNull();

    const never = new Promise(() => undefined);
    api.listInstalledSecretKeys.mockReturnValue(never);
    await render({ pluginId: "p", declaredDefault: "public-web" });
    await render({ pluginId: "p", declaredDefault: "single-host" });
    expect(radio("allowlist").disabled).toBe(true);
    expect(container.querySelector("button")).toBeNull();
    expect(api.setAuditMode).not.toHaveBeenCalled();
  });

  it("shows the saved mode when a read failed while the save ran", async () => {
    api.listInstalledSecretKeys.mockResolvedValueOnce(stored());
    await render({ pluginId: "p", declaredDefault: "public-web" });

    let finishSave: (value: unknown) => void = () => undefined;
    api.setAuditMode.mockReturnValueOnce(
      new Promise((resolve) => {
        finishSave = resolve;
      }),
    );
    await click(radio("single-host"));
    api.listInstalledSecretKeys.mockRejectedValueOnce(new Error("down"));
    await render({ pluginId: "p", declaredDefault: "allowlist" });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector('input[type="radio"]')).toBeNull();

    await act(async () => {
      finishSave({ id: "p", audit_mode: "single-host" });
      await Promise.resolve();
    });
    expect(radio("single-host").checked).toBe(true);
    expect(radio("allowlist").disabled).toBe(false);
  });

  it("offers no choice while the plugin itself is refreshing", async () => {
    api.listInstalledSecretKeys.mockResolvedValue(stored());
    await render({ pluginId: "p", declaredDefault: "public-web" });
    await render({
      pluginId: "p",
      declaredDefault: "public-web",
      refreshing: true,
    });
    expect(radio("allowlist").disabled).toBe(true);
    await click(radio("allowlist"));
    expect(api.setAuditMode).not.toHaveBeenCalled();

    await render({ pluginId: "p", declaredDefault: "public-web" });
    expect(radio("allowlist").disabled).toBe(false);
  });
});
