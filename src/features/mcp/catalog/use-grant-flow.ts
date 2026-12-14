"use client";

import { useState } from "react";

import type { Resource } from "@/lib/use-resource";

import type {
  CatalogEntry,
  CatalogServer,
  PluginMcpGrants,
} from "./catalog-api";
import {
  grantPlugin,
  grantSucceeded,
  type GrantWrite,
  toolsWriteFailed,
} from "./grant-step";
import {
  planPluginServerSetting,
  settingKeysToWrite,
  type SettingPlan,
  writePluginServerSetting,
} from "./plugin-setting";

/** A setting that names another server waits for the administrator's answer. */
export type SettingQuestion = {
  writes: GrantWrite[];
  plan: SettingPlan;
};

/**
 * The grant step's writes in order: tool list, reservation, plugin setting.
 * Servers and grants are reloaded after each write; every write is reported.
 * Only a failed tool write skips the setting: a refused reservation leaves
 * the server open for agents, but the plugin still needs its setting.
 * A server without a catalog entry never fills a setting (the kernel refuses
 * the catalog mismatch).
 */
export function useGrantFlow({
  entry,
  server,
  grants,
  reloadServers,
  onSucceeded,
}: {
  entry: CatalogEntry | undefined;
  server: CatalogServer | null;
  grants: Resource<PluginMcpGrants | undefined>;
  reloadServers: () => Promise<unknown>;
  onSucceeded: () => void;
}) {
  const [writes, setWrites] = useState<GrantWrite[]>([]);
  const [question, setQuestion] = useState<SettingQuestion | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const reload = () => Promise.all([reloadServers(), grants.reload()]);

  const finish = (all: GrantWrite[]) => {
    setWrites(all);
    setBusy(false);
    if (grantSucceeded(all)) onSucceeded();
  };

  const writeSetting = async (
    done: GrantWrite[],
    plan: SettingPlan,
    replace: boolean,
  ) => {
    if (!entry?.plugin || !server) return;
    setBusy(true);
    setQuestion(null);
    const keys = settingKeysToWrite(plan, replace);
    const kept = replace ? [] : plan.replace.map((item) => item.key);
    if (keys.length === 0 && kept.length === 0) {
      finish(done);
      return;
    }
    const result = await writePluginServerSetting(entry.plugin, keys, server.id)
      .then((set): GrantWrite => ({
        kind: "setting",
        ok: true,
        keys: set,
        kept,
      }))
      .catch((cause: unknown): GrantWrite => ({
        kind: "setting",
        ok: false,
        error: cause,
      }));
    if (keys.length > 0) await reload();
    finish([...done, result]);
  };

  const run = async () => {
    if (!entry || !server) return;
    setBusy(true);
    setError(undefined);
    setWrites([]);
    const done = await grantPlugin(entry, server, grants.data, reload).catch(
      (cause: unknown) => {
        setError(cause);
        return null;
      },
    );
    if (!done) {
      setBusy(false);
      return;
    }
    // A saved grant on a plugin that did not restart still gets its setting,
    // and so does one whose reservation was refused.
    if (toolsWriteFailed(done) || !entry.plugin || entry.origin === "manual") {
      finish(done);
      return;
    }
    const plugin = entry.plugin;
    const plan = await planPluginServerSetting(
      plugin,
      entry.catalogId,
      server.id,
    ).catch((cause: unknown) => {
      finish([...done, { kind: "setting", ok: false, error: cause }]);
      return null;
    });
    if (!plan) return;
    if (plan.replace.length > 0) {
      setWrites(done);
      setQuestion({ writes: done, plan });
      setBusy(false);
      return;
    }
    await writeSetting(done, plan, false);
  };

  return {
    writes,
    question,
    busy,
    error,
    run,
    /** The administrator's answer to replacing another server in the setting. */
    answer: (replace: boolean) =>
      question
        ? writeSetting(question.writes, question.plan, replace)
        : Promise.resolve(),
  };
}
