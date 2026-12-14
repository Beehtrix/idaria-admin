/**
 * Pages that moved when the UI took the kernel's glossary names (hard cut in
 * the core, PR 2978): "registry" as a word for where plugins come from became
 * "plugin source". Permanent (308), so old bookmarks and links keep working,
 * query strings included. The kernel's HTTP routes have no such alias.
 */
export const GLOSSARY_REDIRECTS = [
  {
    source: "/system/registries",
    destination: "/system/plugin-sources",
    permanent: true,
  },
] as const;
