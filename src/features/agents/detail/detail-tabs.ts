export const DETAIL_TABS = [
  "identity",
  "availability",
  "model",
  "peers",
  "teams",
  "plugins",
  "tools",
  "work",
  "memory",
  "engine",
  "moderation",
] as const;

export type DetailTab = (typeof DETAIL_TABS)[number];

/** Tabs a standard agent has, in page order. */
export const STANDARD_TABS: readonly DetailTab[] = [
  "identity",
  "availability",
  "model",
  "peers",
  "teams",
  "plugins",
  "tools",
  "work",
  "memory",
];

/**
 * ADR 0023 / spec 2043 §2.3: a moderator has no plugins, tools, memory,
 * chats with other agents, helpers or schedules. Those tabs would only
 * offer a refusal, so they are not offered; the engine and its moderation
 * methods take their place.
 */
export const MODERATOR_TABS: readonly DetailTab[] = [
  "identity",
  "model",
  "teams",
  "engine",
  "moderation",
];

export function parseDetailTab(value: string | undefined): DetailTab {
  return DETAIL_TABS.includes(value as DetailTab)
    ? (value as DetailTab)
    : "identity";
}

export function tabsFor(isModerator: boolean): readonly DetailTab[] {
  return isModerator ? MODERATOR_TABS : STANDARD_TABS;
}

/** A deep link to a tab this agent does not have lands on the first one. */
export function resolveTab(
  requested: DetailTab,
  tabs: readonly DetailTab[],
): DetailTab {
  return tabs.includes(requested) ? requested : (tabs[0] ?? "identity");
}
