/**
 * WUI-22 — a setup row shows its label and help in the UI locale; after a
 * language switch the drafts follow the new locale, so a blur never writes
 * the old locale's text into the new one.
 */
import { NextIntlClientProvider } from "next-intl";
import { act, type ComponentProps, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import de from "../../../../messages/de/builder.json";
import en from "../../../../messages/en/builder.json";
import { SetupFieldsEditor } from "./setup-fields-editor";

const FIELD = {
  key: "api_key",
  label: "API key",
  label_localized: { en: "API key", de: "API-Schlüssel" },
  help_localized: { en: "From the admin page", de: "Aus der Admin-Seite" },
};

let root: Root;
let container: HTMLElement;

beforeEach(() => {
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
});

function renderIn(locale: "de" | "en", onReplace: () => void) {
  // The editor is passed as the third argument of `createElement`, which
  // replaces the placeholder `children`.
  const intl: ComponentProps<typeof NextIntlClientProvider> = {
    locale,
    messages: { builder: locale === "de" ? de : en },
    onError: () => undefined,
    children: null,
  };
  root.render(
    createElement(
      NextIntlClientProvider,
      intl,
      createElement(SetupFieldsEditor, {
        fields: [FIELD],
        providers: [],
        disabled: false,
        onReplace,
      }),
    ),
  );
}

const values = () =>
  [
    ...container.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      "input, textarea",
    ),
  ].map((input) => input.value);

describe("setup row after a language switch", () => {
  it("shows both texts in the new locale and writes nothing", async () => {
    const onReplace = vi.fn();
    await act(async () => renderIn("de", onReplace));
    expect(values()).toEqual(
      expect.arrayContaining(["API-Schlüssel", "Aus der Admin-Seite"]),
    );
    await act(async () => renderIn("en", onReplace));
    expect(values()).toEqual(
      expect.arrayContaining(["API key", "From the admin page"]),
    );
    expect(values()).not.toContain("API-Schlüssel");
    expect(onReplace).not.toHaveBeenCalled();
  });
});
