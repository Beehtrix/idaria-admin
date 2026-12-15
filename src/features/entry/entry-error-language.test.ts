import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/core/api";

import deGlobal from "../../../messages/de/global.json";
import deLogin from "../../../messages/de/login.json";
import deSetup from "../../../messages/de/setup.json";
import enGlobal from "../../../messages/en/global.json";
import enLogin from "../../../messages/en/login.json";
import enSetup from "../../../messages/en/setup.json";
import { LoginScreen } from "./login-screen";
import { SetupScreen } from "./setup-screen";

const api = vi.hoisted(() => ({
  providers: vi.fn(),
  session: vi.fn(),
  setup: vi.fn(),
  login: vi.fn(),
}));

vi.mock("@/lib/core/api", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getAuthProviders: api.providers,
  getSessionStatus: api.session,
  postAuthSetup: api.setup,
  postAuthLogin: api.login,
}));

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));

// The frame draws the cone on a canvas; the forms are what is under test.
vi.mock("./entry-frame", () => ({
  EntryFrame: ({ children }: { children: ReactNode }) => children,
  EntryHeading: () => null,
}));

const MESSAGES = {
  de: { global: deGlobal, setup: deSetup, login: deLogin },
  en: { global: enGlobal, setup: enSetup, login: enLogin },
};

function intl(
  locale: "de" | "en",
): ComponentProps<typeof NextIntlClientProvider> {
  return {
    locale,
    timeZone: "UTC",
    messages: MESSAGES[locale],
    children: null,
  };
}

let root: Root;
let host: HTMLElement;

/** Renders in a language; a second call is what the language switch does. */
async function show(locale: "de" | "en", screen: ReactNode): Promise<void> {
  await act(async () => {
    root.render(createElement(NextIntlClientProvider, intl(locale), screen));
    await Promise.resolve();
  });
}

function type(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit(): Promise<void> {
  await act(async () => {
    host
      .querySelector("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("setup error notice", () => {
  const screen = createElement(SetupScreen, { returnPath: "/" });

  beforeEach(() => {
    api.providers.mockResolvedValue({
      providers: [],
      setup_required: true,
      setup_token_required: true,
      password_policy: { min_length: 8, max_length: 128 },
    });
  });

  it("follows a language switch after the kernel refused the token", async () => {
    api.setup.mockRejectedValue(new ApiError(403, "setup failed: 403"));
    await show("de", screen);
    for (const input of host.querySelectorAll<HTMLInputElement>(
      "input[type=password]",
    )) {
      type(input, "long-enough");
    }
    await submit();
    expect(host.textContent).toContain(deSetup.error.title);
    expect(host.textContent).toContain(deSetup.error.token_invalid);

    await show("en", screen);
    expect(host.textContent).toContain(enSetup.error.title);
    expect(host.textContent).toContain(enSetup.error.token_invalid);
    expect(host.textContent).not.toContain(deSetup.error.title);
    expect(host.textContent).not.toContain(deSetup.error.token_invalid);
  });

  it("follows a language switch for a password that is too short", async () => {
    await show("de", screen);
    for (const input of host.querySelectorAll<HTMLInputElement>(
      "input[type=password]",
    )) {
      type(input, "short");
    }
    await submit();
    expect(api.setup).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Das Passwort ist zu kurz.");

    await show("en", screen);
    expect(host.textContent).toContain("The password is too short.");
    expect(host.textContent).not.toContain("Das Passwort ist zu kurz.");
  });
});

describe("setup screen while the wizard is closed", () => {
  const screen = createElement(SetupScreen, { returnPath: "/" });
  const closed = (setup_state?: string) => ({
    providers: [],
    setup_required: false,
    setup_token_required: false,
    ...(setup_state ? { setup_state } : {}),
  });

  it("sends the browser to the login only when accounts exist", async () => {
    api.providers.mockResolvedValue(closed("locked"));
    await show("en", screen);
    expect(router.replace).toHaveBeenCalledWith("/login?return=%2F&setup=done");
  });

  it("keeps the redirect for a kernel that does not name the reason", async () => {
    api.providers.mockResolvedValue(closed());
    await show("en", screen);
    expect(router.replace).toHaveBeenCalledWith("/login?return=%2F&setup=done");
  });

  it("shows the restart hint when the users table was emptied after the start", async () => {
    api.providers.mockResolvedValue(closed("disabled_at_boot"));
    await show("en", screen);
    expect(router.replace).not.toHaveBeenCalled();
    expect(host.textContent).toContain(enSetup.closed.title);
    expect(host.textContent).toContain(enSetup.error.disabled);
    expect(host.querySelector("form")).toBeNull();
  });

  it("names the missing local provider", async () => {
    api.providers.mockResolvedValue(closed("no_local_provider"));
    await show("de", screen);
    expect(router.replace).not.toHaveBeenCalled();
    expect(host.textContent).toContain(deSetup.closed.title);
    expect(host.textContent).toContain(deSetup.error.no_local_provider);
  });
});

describe("login error notice", () => {
  it("follows a language switch after wrong credentials", async () => {
    api.session.mockResolvedValue({ authenticated: false });
    api.providers.mockResolvedValue({
      providers: [{ id: "local", kind: "password", displayName: "Password" }],
      setup_required: false,
      setup_token_required: false,
    });
    api.login.mockRejectedValue(new ApiError(401, "login failed: 401"));
    const screen = createElement(LoginScreen, {
      returnPath: "/",
      forceForm: false,
      setupDone: false,
      callbackError: null,
      instance: null,
    });
    await show("de", screen);
    await submit();
    expect(host.textContent).toContain(deLogin.error.invalid_credentials);

    await show("en", screen);
    expect(host.textContent).toContain(enLogin.error.title);
    expect(host.textContent).toContain(enLogin.error.invalid_credentials);
    expect(host.textContent).not.toContain(deLogin.error.invalid_credentials);
  });
});
