import type { StoreTab } from "@/lib/core/plugin-counts";
import type { PluginKind } from "@/lib/core/store-types";

export const MAX_QUERY = 100;
export const SOURCES: readonly StoreTab[] = ["sources", "local", "installed"];
/** Every kind the kernel knows (spec 2042 §5.10), the retired one last. */
export const KINDS = [
  "all",
  "integration",
  "tool",
  "skill",
  "channel",
  "model",
  "blueprint",
  "system-function",
  "agent-template",
  "agent",
] as const satisfies readonly ("all" | PluginKind)[];

export type KindFilter = (typeof KINDS)[number];

export function parseSource(value: string | undefined): StoreTab | undefined {
  return SOURCES.includes(value as StoreTab) ? (value as StoreTab) : undefined;
}

export function parseKind(value: string | undefined): KindFilter {
  return KINDS.includes(value as KindFilter) ? (value as KindFilter) : "all";
}

export function parseQuery(value: string | undefined): string {
  return (value ?? "").trim().slice(0, MAX_QUERY);
}
