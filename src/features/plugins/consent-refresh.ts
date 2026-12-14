import type { PluginGrantsView } from "@/lib/core/api";

/**
 * ADR 0424 — the grants pane and the access section edit two halves of one
 * consent surface with one revision. After one of them saved, the other reads
 * the view again and decides what to do with its own edits:
 *
 * - `reset`: no local edits; show the new state;
 * - `keep`: local edits made on a half that did not change since; take the
 *   new revision and keep them;
 * - `conflict`: its own half changed as well (another tab, another
 *   admin); the edits were made on a state that is gone, so the new state
 *   is shown with the conflict notice, exactly as a refused save would.
 *
 * Taking the new revision with edits on a changed half would let a save
 * overwrite what changed without the kernel's 409 (idaria-admin#51).
 */
export type RefreshDecision = "reset" | "keep" | "conflict";

export function refreshDecision(
  before: PluginGrantsView | null,
  next: PluginGrantsView,
  dirty: boolean,
  halfOf: (view: PluginGrantsView) => string,
): RefreshDecision {
  if (!dirty || before === null) return "reset";
  return halfOf(before) === halfOf(next) ? "keep" : "conflict";
}

type Loose = Record<string, unknown>;

function without(record: unknown, keys: readonly string[]): Loose {
  return Object.fromEntries(
    Object.entries(record as Loose).filter(([key]) => !keys.includes(key)),
  );
}

/** Fields that report the plugin's state, not consent. */
const STATE_FIELDS = [
  "revision",
  "state",
  "restart_pending",
  "missing",
  "last_activation_error",
  "last_activation_error_at",
  "last_activation_error_code",
] as const;

const ACCESS_FIELDS = [
  "orphaned_access_scopes",
  "access_scopes_unreadable",
  "access_scopes_unavailable",
] as const;

/** Everything the grants pane writes: the view without the access scopes. */
export function grantsHalf(view: PluginGrantsView): string {
  return JSON.stringify({
    ...without(view, [...STATE_FIELDS, ...ACCESS_FIELDS]),
    declared: without(view.declared, ["access_scopes"]),
    granted: without(view.granted, ["access_scopes"]),
  });
}

/** Everything the access section writes. */
export function accessHalf(view: PluginGrantsView): string {
  const raw = view as PluginGrantsView & Loose;
  return JSON.stringify({
    declared: (view.declared as Loose)["access_scopes"] ?? null,
    granted: (view.granted as Loose)["access_scopes"] ?? null,
    orphaned: raw["orphaned_access_scopes"] ?? null,
    unreadable: raw["access_scopes_unreadable"] ?? null,
    unavailable: raw["access_scopes_unavailable"] ?? null,
  });
}
