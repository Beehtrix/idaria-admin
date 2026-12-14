import { describe, expect, it } from "vitest";

import de from "../../../messages/de/global.json";
import en from "../../../messages/en/global.json";
import {
  ERROR_HELP_CODES,
  isErrorHelpCode,
  resolveErrorHelp,
} from "./error-help";

/**
 * The stub echoes the key it was asked for. That is the point: this file
 * proves the resolver reaches the RIGHT catalogue keys without ever asserting
 * on English prose, which would make every copy edit a test edit.
 */
const echoT = (key: string): string => key;

describe("resolveErrorHelp", () => {
  it("resolves a catalogued code to its what/next keys", () => {
    expect(resolveErrorHelp("store.list_failed", echoT)).toEqual({
      what: "errorHelp.store.list_failed.what",
      next: "errorHelp.store.list_failed.next",
    });
  });

  it("attaches the in-app route for a code that has one", () => {
    const help = resolveErrorHelp("store.plugin_not_found", echoT);

    expect(help?.actionHref).toBe("/capabilities/plugins");
  });

  it("leaves actionHref off a code with no route", () => {
    const help = resolveErrorHelp("providers.key_rejected", echoT);

    expect(help).not.toHaveProperty("actionHref");
  });

  it("returns null for a code the catalogue does not cover", () => {
    expect(resolveErrorHelp("does.not.exist", echoT)).toBeNull();
  });

  it("returns null for null and undefined", () => {
    expect(resolveErrorHelp(null, echoT)).toBeNull();
    expect(resolveErrorHelp(undefined, echoT)).toBeNull();
  });

  it("never calls the translator for an uncatalogued code", () => {
    const calls: string[] = [];

    resolveErrorHelp("does.not.exist", (key) => {
      calls.push(key);
      return key;
    });

    // next-intl throws (or renders the key) for a missing message, so the
    // membership check has to come first, not after.
    expect(calls).toEqual([]);
  });
});

describe("#2734, #2735 neutral failure codes", () => {
  it.each([
    "agent_priorities.delete_failed",
    "agent_priorities.read_failed",
    "agent_priorities.write_failed",
    "dev_graph.read_failed",
    "domains.read_failed",
    "embeddingProvider.read_failed",
    "graph_lifecycle.read_failed",
    "graph_lifecycle.run_failed",
    "providers.oauth_store_failed",
    "source_config.internal",
    "source_install.internal",
    "transcriptionProvider.read_failed",
    "update_history_failed",
    "usage.dashboard_failed",
    "vault_status.read_failed",
  ])("%s resolves to its what/next keys", (code) => {
    expect(resolveErrorHelp(code, echoT)).toEqual({
      what: `errorHelp.${code}.what`,
      next: `errorHelp.${code}.next`,
    });
  });
});

describe("isErrorHelpCode", () => {
  it("accepts every code in the catalogue list", () => {
    for (const code of ERROR_HELP_CODES)
      expect(isErrorHelpCode(code)).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isErrorHelpCode("store.nope")).toBe(false);
    expect(isErrorHelpCode("")).toBe(false);
    expect(isErrorHelpCode(null)).toBe(false);
  });
});

describe("error-help copy", () => {
  it.each([
    ["de", de],
    ["en", en],
  ] as const)("has %s what/next for every catalogued code", (_, messages) => {
    // A code is a path under `error_help`: `store.list_failed` is two
    // levels deep, a code without a dot (`update_history_failed`) one.
    const entryOf = (
      code: string,
    ): { what?: string; next?: string } | undefined =>
      code
        .split(".")
        .reduce<unknown>(
          (node, part) =>
            node !== null && typeof node === "object"
              ? (node as Record<string, unknown>)[part]
              : undefined,
          messages.error_help,
        ) as { what?: string; next?: string } | undefined;
    for (const code of ERROR_HELP_CODES) {
      expect(entryOf(code)?.what, code).toBeTruthy();
      expect(entryOf(code)?.next, code).toBeTruthy();
    }
  });
});
