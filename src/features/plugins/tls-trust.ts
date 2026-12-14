import type { PluginGrantsView, PluginTlsTrustView } from "@/lib/core/api";

/** ADR-0395: one host plus the certificates trusted for it. */
export type TlsTrustEntry = { host: string; ca_pem: string };

/** The kernel refuses more; the form stops one step earlier. */
export const MAX_TLS_TRUST_HOSTS = 8;

const PEM_CERTIFICATE = "-----BEGIN CERTIFICATE-----";
const HOST_LABEL = /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export function networkHostsOf(view: PluginGrantsView): string[] {
  return view.declared.network_hosts ?? [];
}

export function storedTlsTrustOf(view: PluginGrantsView): PluginTlsTrustView[] {
  return view.granted.tls_trust ?? [];
}

/** An older kernel sends neither field, and then the pane shows nothing new. */
export function showsTlsTrust(view: PluginGrantsView): boolean {
  return networkHostsOf(view).length > 0 || storedTlsTrustOf(view).length > 0;
}

/** What the pane starts from. Entries that no longer apply are left out:
 *  the kernel refuses them, so the next save drops them. */
export function tlsTrustSelectionOf(view: PluginGrantsView): TlsTrustEntry[] {
  return storedTlsTrustOf(view)
    .filter((entry) => entry.applies)
    .map(({ host, ca_pem }) => ({ host, ca_pem }));
}

/** Same rule as the kernel's `buildHostMatcher`: `*.x` covers one label. */
export function hostMatches(pattern: string, host: string): boolean {
  const p = pattern.trim().toLowerCase();
  if (!p.startsWith("*.")) return host === p;
  const suffix = p.slice(2);
  if (!host.endsWith(`.${suffix}`)) return false;
  const label = host.slice(0, host.length - suffix.length - 1);
  return label.length > 0 && !label.includes(".");
}

/** Hosts compare case-insensitively: the kernel stores IPv6 hosts in
 *  canonical lower-case form, not as typed. */
export function sameHost(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function isWildcardHost(pattern: string): boolean {
  return pattern.trim().startsWith("*.");
}

/** The exact host, lower-cased, or `null` for anything that is not one host
 *  name or IP (scheme, port, path, wildcard). The kernel checks again. */
export function normalizeTrustHost(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  const host =
    trimmed.startsWith("[") && trimmed.endsWith("]")
      ? trimmed.slice(1, -1)
      : trimmed;
  if (host.length === 0 || host.length > 253) return null;
  if (IPV4.test(host)) return host;
  if (host.includes(":")) return /^[0-9a-f:.]+$/.test(host) ? host : null;
  return host.split(".").every((label) => HOST_LABEL.test(label)) ? host : null;
}

export function isNamedHost(networkHosts: readonly string[], host: string) {
  return networkHosts.some((pattern) => hostMatches(pattern, host));
}

/** Light check only: the kernel parses the certificates. */
export function looksLikeCertificate(pem: string): boolean {
  return pem.includes(PEM_CERTIFICATE);
}

/** A second certificate for the same host replaces the first. */
export function withTlsTrust(
  selection: readonly TlsTrustEntry[],
  entry: TlsTrustEntry,
): TlsTrustEntry[] {
  return [
    ...selection.filter((item) => !sameHost(item.host, entry.host)),
    entry,
  ];
}

export function withoutTlsTrust(
  selection: readonly TlsTrustEntry[],
  host: string,
): TlsTrustEntry[] {
  return selection.filter((item) => !sameHost(item.host, host));
}

export type TlsTrustRow =
  /** On record and stays. */
  | { kind: "kept"; host: string; stored: PluginTlsTrustView }
  /** New or replaced; the kernel reads it on save. */
  | { kind: "added"; host: string; replaces: PluginTlsTrustView | null }
  /** On record, taken out by the administrator; goes on save. */
  | { kind: "removed"; host: string; stored: PluginTlsTrustView }
  /** On record for a host the plugin no longer names; goes on save. */
  | { kind: "no_effect"; host: string; stored: PluginTlsTrustView };

/** What is on record next to what the next save writes, one row per host. */
export function tlsTrustRows(
  stored: readonly PluginTlsTrustView[],
  selection: readonly TlsTrustEntry[],
): TlsTrustRow[] {
  const byHost = new Map(
    stored.map((entry) => [entry.host.toLowerCase(), entry]),
  );
  const chosen = new Set(selection.map((entry) => entry.host.toLowerCase()));
  const current: TlsTrustRow[] = selection.map((entry) => {
    const record = byHost.get(entry.host.toLowerCase());
    if (record?.applies && record.ca_pem === entry.ca_pem) {
      return { kind: "kept", host: entry.host, stored: record };
    }
    return { kind: "added", host: entry.host, replaces: record ?? null };
  });
  const leaving: TlsTrustRow[] = stored
    .filter((entry) => !chosen.has(entry.host.toLowerCase()))
    .map((entry) =>
      entry.applies
        ? { kind: "removed", host: entry.host, stored: entry }
        : { kind: "no_effect", host: entry.host, stored: entry },
    );
  return [...current, ...leaving];
}

/**
 * Whether a save has to send `tls_trust`: the administrator added, replaced or
 * removed an entry, or stored entries that no longer apply are dropped. An
 * unchanged set stays out of the body, because the kernel re-checks every
 * certificate it is sent and would refuse one that expired since.
 */
export function tlsTrustChanged(
  stored: readonly PluginTlsTrustView[],
  selection: readonly TlsTrustEntry[],
): boolean {
  return tlsTrustRows(stored, selection).some((row) => row.kind !== "kept");
}
