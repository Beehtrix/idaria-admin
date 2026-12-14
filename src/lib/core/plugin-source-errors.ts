/**
 * #1482 — a source fetch failure as a localized reason.
 *
 * The middleware's `error.message` is English by construction (it has no
 * request locale) and may name internal hosts, so the UI leads with a catalog
 * line chosen by the stable `error.code` and shows the message only as the
 * technical detail behind it (web-ui/CLAUDE.md, checklist item 3).
 */
export type PluginSourceErrorKey =
  "timeout" | "network" | "http" | "badIndex" | "tooLarge" | "unknown";

const BY_CODE: Readonly<Record<string, PluginSourceErrorKey>> = {
  "plugin_source.timeout": "timeout",
  "plugin_source.network": "network",
  "plugin_source.index_http": "http",
  "plugin_source.index_parse": "badIndex",
  "plugin_source.index_shape": "badIndex",
  "plugin_source.index_version": "badIndex",
  "plugin_source.too_large": "tooLarge",
};

/** Leaf under `registryStatus.errors` for a `source.*` code. */
export function pluginSourceErrorKey(
  code: string | undefined,
): PluginSourceErrorKey {
  return (code && BY_CODE[code]) || "unknown";
}
