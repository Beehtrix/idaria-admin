import { type AdminAgentDto, isModeratorAgent } from "@/lib/core/agents";
import type {
  ConsultationGrantDto,
  DisclosureLevel,
} from "@/lib/core/consultation";

export const MAX_CALLS_PER_TURN = 10;
export const MAX_CALLS_PER_DAY = 10_000;
export const DEFAULT_CALLS_PER_TURN = 2;
export const DEFAULT_CALLS_PER_DAY = 50;

/** Disclosure keys the form edits; other keys of a stored grant are kept. */
export const FORM_DISCLOSURE_KEYS = ["context", "default"] as const;

/** The level the runtime applies: the key, else `default`, else `none`. */
export function effectiveLevel(
  disclosure: Readonly<Record<string, DisclosureLevel>>,
  key: string,
): DisclosureLevel {
  return disclosure[key] ?? disclosure["default"] ?? "none";
}

/** A whole number within 1…max; anything unreadable is the fallback. */
export function clampCalls(raw: string, max: number, fallback: number): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(Math.max(n, 1), max);
}

function enabledPlugins(agent: AdminAgentDto | undefined): Set<string> {
  return new Set(
    (agent?.plugins ?? []).filter((p) => p.enabled).map((p) => p.id),
  );
}

/**
 * Capabilities a grant may name: plugins both agents hold enabled (the
 * runtime envelope is grant ∩ A ∩ B), plus stored ones that are no longer
 * shared — kept on save, they come back with the plugin.
 */
export function offeredCapabilities(
  self: AdminAgentDto,
  target: AdminAgentDto | undefined,
  stored: readonly string[],
): { shared: string[]; stale: string[] } {
  const theirs = enabledPlugins(target);
  const shared = [...enabledPlugins(self)]
    .filter((id) => theirs.has(id))
    .sort();
  const stale = stored.filter((id) => !shared.includes(id)).sort();
  return { shared, stale };
}

/** Agents a new grant may name: enabled, not moderators, not A, not granted. */
export function grantTargets(
  agents: readonly AdminAgentDto[],
  selfSlug: string,
  consults: readonly ConsultationGrantDto[],
): AdminAgentDto[] {
  const granted = new Set(consults.map((grant) => grant.to));
  return agents.filter(
    (agent) =>
      agent.slug !== selfSlug &&
      agent.status === "enabled" &&
      !isModeratorAgent(agent) &&
      !granted.has(agent.slug),
  );
}
