import type { Plugin } from "@/lib/core/store-types";

import {
  type ConnectStage,
  connectStage,
} from "../connect-system/connect-system-logic";

/**
 * Where the package a plugin depends on stands. A dependency is about the
 * instance, not about the agent: the kernel resolves the parent's service for
 * every installed plugin, so the parent need not be assigned to the agent.
 * `connected` and `setup` and `install` are the store's readiness; `installed`
 * means the instance has the package and the store said nothing more.
 */
export type DependencyStage = ConnectStage | "installed";

export type PluginDependency = {
  id: string;
  name: string;
  stage: DependencyStage;
};

/** A dependency the administrator has to act on before the plugin can work. */
export function dependencyNeedsAction(dependency: PluginDependency): boolean {
  return dependency.stage === "install" || dependency.stage === "setup";
}

/**
 * The packages a plugin depends on, each with where it stands.
 * `installed` holds the ids and names of the packages the instance has (the
 * assignment catalogue); `store` is the store's view with readiness, when it
 * could be read.
 */
export function pluginDependencies(
  dependsOn: readonly string[],
  installed: ReadonlyMap<string, { name: string }>,
  store: ReadonlyMap<string, Plugin> | null,
): PluginDependency[] {
  return dependsOn.map((id) => {
    const listed = store?.get(id);
    const name = listed?.name ?? installed.get(id)?.name ?? id;
    if (listed) return { id, name, stage: connectStage(listed) };
    return { id, name, stage: installed.has(id) ? "installed" : "install" };
  });
}
