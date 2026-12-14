import type { IconName } from "@/components/ui";
import {
  type AdminCapabilities,
  type CapabilityKey,
  hasCapability,
} from "@/lib/admin-capabilities";
import type { NavEntryDto } from "@/lib/core/navigation";

export type CountKey = "approvals" | "fields" | "reports" | "incidents";

export type NavLeaf = {
  href: string;
  /** Key in `shell.nav`, for the core destinations. */
  labelKey?: string;
  /** Plugin entries bring a label resolved by the middleware. */
  label?: string;
  count?: CountKey;
  /** ADR 0398: shown only when the instance has this capability. */
  requires?: CapabilityKey;
};

export type NavGroup = {
  key: string;
  icon: IconName;
  items: NavLeaf[];
};

export const DASHBOARD: NavLeaf & { icon: IconName } = {
  href: "/",
  labelKey: "dashboard",
  icon: "home",
};

export const HELP_HREF = "/help";

export const CORE_GROUPS: readonly NavGroup[] = [
  {
    key: "agents",
    icon: "target",
    items: [
      { href: "/agents/all", labelKey: "agents" },
      { href: "/agents/channels", labelKey: "channels" },
      { href: "/agents/canvas", labelKey: "canvas" },
    ],
  },
  {
    key: "capabilities",
    icon: "puzzle",
    items: [
      { href: "/capabilities/plugins", labelKey: "plugins" },
      { href: "/capabilities/builder", labelKey: "builder" },
      { href: "/capabilities/skills", labelKey: "skills" },
      { href: "/capabilities/mcp", labelKey: "mcp" },
      { href: "/capabilities/published-apps", labelKey: "published_apps" },
    ],
  },
  {
    key: "flows",
    icon: "branch",
    items: [
      { href: "/flows/workflows", labelKey: "workflows", count: "incidents" },
      { href: "/flows/approvals", labelKey: "approvals", count: "approvals" },
      { href: "/flows/routines", labelKey: "routines" },
      { href: "/flows/webhooks", labelKey: "webhooks" },
      { href: "/flows/triggers", labelKey: "triggers" },
    ],
  },
  {
    key: "privacy",
    icon: "shield",
    items: [
      { href: "/privacy/fields", labelKey: "fields", count: "fields" },
      { href: "/privacy/evidence", labelKey: "evidence" },
      { href: "/privacy/reports", labelKey: "reports", count: "reports" },
    ],
  },
  {
    key: "knowledge",
    icon: "brain",
    items: [
      { href: "/knowledge/memories", labelKey: "memories" },
      { href: "/knowledge/context", labelKey: "context" },
      { href: "/knowledge/datasets", labelKey: "datasets" },
      { href: "/knowledge/maintenance", labelKey: "maintenance" },
      { href: "/knowledge/topics", labelKey: "topics" },
      { href: "/knowledge/bulk-promote", labelKey: "bulk_promote" },
      { href: "/knowledge/graph", labelKey: "graph" },
      { href: "/knowledge/lifecycle", labelKey: "lifecycle" },
      { href: "/knowledge/priorities", labelKey: "priorities" },
    ],
  },
  {
    key: "system",
    icon: "sun",
    items: [
      { href: "/system/llm", labelKey: "llm" },
      { href: "/system/embeddings", labelKey: "embeddings" },
      { href: "/system/transcription", labelKey: "transcription" },
      { href: "/system/storage", labelKey: "storage" },
      { href: "/system/sandboxes", labelKey: "sandboxes" },
      { href: "/system/usage", labelKey: "usage" },
      { href: "/system/platform", labelKey: "platform" },
      { href: "/system/update", labelKey: "update" },
      { href: "/system/plugin-sources", labelKey: "sources" },
      { href: "/system/domains", labelKey: "domains" },
    ],
  },
  {
    key: "access",
    icon: "lock",
    items: [
      { href: "/access/users", labelKey: "users" },
      {
        href: "/access/directory",
        labelKey: "directory",
        requires: "entraDirectory",
      },
      { href: "/access/credentials", labelKey: "credentials" },
      { href: "/access/auth", labelKey: "auth" },
      { href: "/access/api-keys", labelKey: "api_keys" },
      { href: "/access/audit", labelKey: "audit" },
    ],
  },
];

export const PLUGIN_GROUP_KEY = "plugins";

/** Clusters plugins name today, from the old navigation. */
const LEGACY_CLUSTERS: Readonly<Record<string, string>> = {
  pluginsCluster: "capabilities",
  adminCluster: "system",
};

function compareCodepoints(a: string, b: string) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

/**
 * Adds plugin entries to the navigation. An entry naming a group joins it,
 * everything else lands in „Von Plugins“. Collisions with a core destination
 * are dropped, and across plugins the first entry wins.
 */
export function mergePluginEntries(
  entries: readonly NavEntryDto[],
): readonly NavGroup[] {
  const taken = new Set<string>([DASHBOARD.href, HELP_HREF]);
  for (const group of CORE_GROUPS) {
    for (const item of group.items) taken.add(item.href);
  }

  // No localeCompare: server and client have to agree on the order.
  const ordered = [...entries].sort(
    (a, b) =>
      a.order - b.order ||
      compareCodepoints(a.label, b.label) ||
      compareCodepoints(a.pluginId, b.pluginId) ||
      compareCodepoints(a.navId, b.navId),
  );

  const added = new Map<string, NavLeaf[]>();
  const groupKeys = new Set(CORE_GROUPS.map((group) => group.key));
  for (const entry of ordered) {
    if (taken.has(entry.href)) continue;
    taken.add(entry.href);
    const cluster = entry.cluster
      ? (LEGACY_CLUSTERS[entry.cluster] ?? entry.cluster)
      : undefined;
    const key = cluster && groupKeys.has(cluster) ? cluster : PLUGIN_GROUP_KEY;
    const bucket = added.get(key) ?? [];
    bucket.push({ href: entry.href, label: entry.label });
    added.set(key, bucket);
  }

  const merged = CORE_GROUPS.map((group) => {
    const extra = added.get(group.key);
    return extra ? { ...group, items: [...group.items, ...extra] } : group;
  });

  const own = added.get(PLUGIN_GROUP_KEY);
  return own
    ? [...merged, { key: PLUGIN_GROUP_KEY, icon: "puzzle", items: own }]
    : merged;
}

function isWithin(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The destination with the longest path that contains `pathname`. */
export function activeHref(
  pathname: string,
  hrefs: readonly string[],
): string | undefined {
  let best: string | undefined;
  for (const href of hrefs) {
    if (!isWithin(pathname, href)) continue;
    if (!best || href.length > best.length) best = href;
  }
  return best;
}

export function allHrefs(groups: readonly NavGroup[]): string[] {
  return [
    DASHBOARD.href,
    HELP_HREF,
    ...groups.flatMap((group) => group.items.map((item) => item.href)),
  ];
}

/**
 * ADR 0398 — drops core destinations whose capability the instance lacks.
 * Runs after the plugin merge, so a hidden core href still blocks a plugin
 * entry claiming the same path. Groups left empty disappear.
 */
export function gateByCapabilities(
  groups: readonly NavGroup[],
  capabilities: AdminCapabilities | null,
): readonly NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) => !item.requires || hasCapability(capabilities, item.requires),
      ),
    }))
    .filter((group) => group.items.length > 0);
}
