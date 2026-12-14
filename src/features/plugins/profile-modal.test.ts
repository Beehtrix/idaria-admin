/** idaria-admin#109 — the intro names the state the dialog checks and stays
 *  with the selection. */
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";

import de from "../../../messages/de/plugins.json";
import en from "../../../messages/en/plugins.json";
import {
  button,
  click,
  installKernel,
  json,
  mount,
  unmount,
} from "./plugin-data/test-render";
import { ProfileModal } from "./profile-modal";

const copy = de.profile;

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

const profiles = [
  {
    id: "production",
    name: "Recommended Production",
    description: "Full stack.",
    plugin_count: 4,
    plugin_ids: ["a", "b", "c", "d"],
  },
];

function render() {
  return mount(
    createElement(ProfileModal, {
      profiles,
      onClose: () => undefined,
      onApplied: () => undefined,
    }),
  );
}

afterEach(unmount);

describe("ProfileModal", () => {
  it("shows the intro while a profile is chosen", async () => {
    const root = await render();
    expect(root.textContent).toContain(copy.intro);
  });

  it("drops the intro above the result", async () => {
    installKernel(() =>
      json({
        profile_id: "production",
        installed: [{ id: "a", version: "1.0.0" }],
        skipped: [],
        errored: [],
      }),
    );
    const root = await render();
    await click(button(root, copy.apply));
    const text = root.textContent ?? "";
    expect(text).toContain("1 installiert · 0 übersprungen · 0 fehlgeschlagen");
    expect(text).not.toContain(copy.intro);
  });

  it("drops the intro above a failed run", async () => {
    installKernel(() => json({ error: "boom" }, 500));
    const root = await render();
    await click(button(root, copy.apply));
    const text = root.textContent ?? "";
    expect(text).toContain(copy.try_another);
    expect(text).not.toContain(copy.intro);
  });

  it("does not claim that nothing is installed", () => {
    expect(copy.intro).toContain("keine eigenen Plugins");
    expect(en.profile.intro).toContain("any plugins of your own");
    expect(en.profile.bundled_blank).not.toContain("Plugins's");
  });
});
