import { describe, expect, it } from "vitest";

import { ApiError } from "@/lib/core/api";

import {
  blueprintPluginNotRunning,
  isForeignTemplate,
  isSlugTaken,
  outcomeSteps,
  templatesForLocale,
} from "./create-flow";

describe("outcomeSteps", () => {
  it("marks done, failed and the steps that never ran", () => {
    expect(
      outcomeSteps({
        ok: false,
        slug: "mira",
        failedStep: "grants",
        error: "declined",
        done: ["create", "availability"],
      }),
    ).toEqual([
      { step: "create", state: "done" },
      { step: "identity", state: "pending" },
      { step: "availability", state: "done" },
      { step: "grants", state: "failed" },
      { step: "enable", state: "pending" },
    ]);
  });
});

describe("isSlugTaken", () => {
  const error = (body: Record<string, unknown>) =>
    new ApiError(409, "x", JSON.stringify(body));
  it("reads the codes and the store's plain 409", () => {
    expect(isSlugTaken(error({ error: "slug_taken" }))).toBe(true);
    expect(
      isSlugTaken(
        error({
          error: "config_validation",
          message: "agent 'a' already exists",
        }),
      ),
    ).toBe(true);
    expect(isSlugTaken(error({ error: "config_validation" }))).toBe(false);
  });
});

describe("blueprintPluginNotRunning", () => {
  it("names the plugin", () => {
    expect(
      blueprintPluginNotRunning(
        new ApiError(
          409,
          "x",
          JSON.stringify({
            error: "blueprint_plugin_not_running",
            plugin_id: "@idaria/moderator",
          }),
        ),
      ),
    ).toBe("@idaria/moderator");
    expect(blueprintPluginNotRunning(new Error("x"))).toBeNull();
  });
});

describe("templatesForLocale", () => {
  const tpl = (plugin_id: string, id: string, language: string | null) => ({
    plugin_id,
    template_id: id,
    language,
  });
  const items = [
    tpl("ref", "companion", "en"),
    tpl("ref", "companion-de", "de"),
    tpl("seo", "seo", "en"),
    tpl("misc", "plain", null),
  ];
  it("keeps the UI language and falls back per plugin", () => {
    expect(
      templatesForLocale(items, "de").map((item) => item.template_id),
    ).toEqual(["companion-de", "seo", "plain"]);
    expect(
      templatesForLocale(items, "en-GB").map((item) => item.template_id),
    ).toEqual(["companion", "seo", "plain"]);
  });
  it("marks only templates in another language", () => {
    expect(isForeignTemplate(tpl("seo", "seo", "en"), "de")).toBe(true);
    expect(isForeignTemplate(tpl("seo", "seo", "DE"), "de")).toBe(false);
    expect(isForeignTemplate(tpl("misc", "plain", null), "de")).toBe(false);
  });
});
