import { ApiError, type PluginGrantsView } from "@/lib/core/api";

import {
  directMessagesOf,
  draftOf,
  payloadOf,
  policyChanged,
  type PolicyDraft,
  type PolicyPayload,
  policyProblems,
  type ReachConfirmation,
  reachConfirmation,
} from "./direct-messages-policy";
import { kernelCapabilityGrants } from "./kernel-capability-grants";
import {
  showsTlsTrust,
  storedTlsTrustOf,
  tlsTrustChanged,
  type TlsTrustEntry,
  tlsTrustSelectionOf,
} from "./tls-trust";

/** What the grants pane will write. Starts from what is actually granted. */
export type GrantsSelection = {
  sql?: boolean;
  paths: string[];
  tls: TlsTrustEntry[];
  /** ADR-0407: kernel capabilities switched on. */
  capabilities: string[];
  /** A capability switch was changed since the view was loaded. */
  capabilitiesTouched: boolean;
  /** ADR-0420: the direct-message policy; `null` when the kernel shows none. */
  directMessages: PolicyDraft | null;
};

export type GrantsPayload = {
  sql?: boolean;
  public_paths?: string[];
  tls_trust?: TlsTrustEntry[];
  kernel_capabilities?: string[];
  /** ADR-0420: the complete policy, `null` revokes. */
  direct_messages?: PolicyPayload;
};

export function grantsSelectionOf(view: PluginGrantsView): GrantsSelection {
  const dm = directMessagesOf(view);
  return {
    ...(view.declared.sql ? { sql: view.granted.sql } : {}),
    paths: [...view.granted.public_paths],
    tls: tlsTrustSelectionOf(view),
    capabilities: [...kernelCapabilityGrants(view).granted],
    capabilitiesTouched: false,
    directMessages: dm ? draftOf(dm) : null,
  };
}

/**
 * The PUT body. A key is sent only when the pane speaks to that grant: an
 * absent key leaves it alone, a present list is the complete set.
 *
 * `kernel_capabilities` goes only when a switch changed or an orphan is to
 * go, so a pane loaded before a revoke in another tab cannot grant it again.
 *
 * `tls_trust` goes only when it changed. Should nothing else be in the body
 * (a plugin with network hosts only), the complete set goes as before: the
 * kernel refuses a body without any key.
 */
export function grantsPayload(
  view: PluginGrantsView,
  selection: GrantsSelection,
): GrantsPayload {
  const declaredPaths = view.declared.public_paths;
  const hasPaths =
    declaredPaths.length > 0 || view.orphaned_public_paths.length > 0;
  const capabilities = kernelCapabilityGrants(view);
  const sendCapabilities =
    selection.capabilitiesTouched || capabilities.orphaned.length > 0;
  // ADR-0420 — only a change goes, so a pane loaded before a revoke in
  // another tab cannot grant it again (the revision check backs this up).
  const dm = directMessagesOf(view);
  const sendDirectMessages =
    dm !== null &&
    selection.directMessages !== null &&
    policyChanged(dm, selection.directMessages);
  const base: GrantsPayload = {
    ...(selection.sql === undefined ? {} : { sql: selection.sql }),
    ...(hasPaths
      ? {
          public_paths: selection.paths.filter((path) =>
            declaredPaths.includes(path),
          ),
        }
      : {}),
    ...(sendCapabilities
      ? {
          kernel_capabilities: selection.capabilities.filter((id) =>
            capabilities.declared.includes(id),
          ),
        }
      : {}),
    ...(sendDirectMessages && selection.directMessages
      ? { direct_messages: payloadOf(selection.directMessages) }
      : {}),
  };
  const sendTls =
    showsTlsTrust(view) &&
    (tlsTrustChanged(storedTlsTrustOf(view), selection.tls) ||
      isEmptyGrantsPayload(base));
  if (!sendTls) return base;
  return {
    ...base,
    tls_trust: selection.tls.map(({ host, ca_pem }) => ({ host, ca_pem })),
  };
}

/**
 * The install step's body: only the kinds the manifest declares. Nothing is
 * granted at install time, so the ticked capabilities (possibly none) are a
 * complete answer; the kernel refuses a body without any grant.
 */
export function installGrantsPayload(
  view: PluginGrantsView,
  answer: { sql: boolean; paths: string[]; capabilities: string[] },
): GrantsPayload {
  const declared = kernelCapabilityGrants(view).declared;
  return {
    ...(view.declared.sql ? { sql: answer.sql } : {}),
    ...(view.declared.public_paths.length > 0
      ? { public_paths: answer.paths }
      : {}),
    ...(declared.length > 0
      ? {
          kernel_capabilities: answer.capabilities.filter((id) =>
            declared.includes(id),
          ),
        }
      : {}),
  };
}

/** The kernel refuses a grants body that sets nothing. */
export function isEmptyGrantsPayload(payload: GrantsPayload): boolean {
  return Object.keys(payload).length === 0;
}

/** `list` with `entry` switched on or off, as a new array. */
export function toggled(
  list: readonly string[],
  entry: string,
  on: boolean,
): string[] {
  const rest = list.filter((item) => item !== entry);
  return on ? [...rest, entry] : rest;
}

/**
 * idaria-admin#51 — the body with the revision of the view it was made on, so
 * the kernel refuses it once the consent changed elsewhere (a public path
 * revoked in another tab would otherwise come back). A view without one
 * (older kernel) sends none: the change is applied unchecked, as before. A
 * view whose revision the kernel could not read is not saved at all
 * ({@link isRevisionReadable}).
 */
export function withExpectedRevision<T extends GrantsPayload>(
  view: PluginGrantsView,
  payload: T,
): T & { expected_revision?: string } {
  const revision = view.revision;
  return typeof revision === "string" && revision !== ""
    ? { ...payload, expected_revision: revision }
    : payload;
}

/**
 * `false` when the kernel said it could not read the consent on record
 * (`revision: null`): a save from this view could not be checked against it,
 * so it waits for a reload. Absent (older kernel) saves unchecked, as before.
 */
export function isRevisionReadable(view: PluginGrantsView): boolean {
  return view.revision !== null;
}

/** The kernel refused a change made on a stale view (idaria-admin#51). */
export function isGrantsRevisionConflict(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status === 409 &&
    error.code === "runtime.grants_revision_conflict"
  );
}

/**
 * What „Übernehmen“ does with this selection:
 * - `blocked`: the button is off (stale view, an invalid policy, no change);
 * - `confirm`: the save lets the plugin reach more of the directory, so the
 *   admin confirms the effect first (ADR-0420);
 * - `save`: it saves at once.
 */
export type SaveGate =
  | {
      kind: "blocked";
      reason: "revision_unreadable" | "policy_invalid" | "unchanged";
    }
  | { kind: "confirm"; reach: ReachConfirmation }
  | { kind: "save" };

export function saveGate(
  view: PluginGrantsView,
  selection: GrantsSelection,
): SaveGate {
  if (!isRevisionReadable(view)) {
    return { kind: "blocked", reason: "revision_unreadable" };
  }
  const dm = directMessagesOf(view);
  const draft = selection.directMessages;
  if (
    dm &&
    draft &&
    policyProblems(draft, dm.declared?.channels ?? []).length > 0
  ) {
    return { kind: "blocked", reason: "policy_invalid" };
  }
  if (isEmptyGrantsPayload(grantsPayload(view, selection))) {
    return { kind: "blocked", reason: "unchanged" };
  }
  const reach =
    dm && draft && policyChanged(dm, draft)
      ? reachConfirmation(dm, draft)
      : null;
  return reach ? { kind: "confirm", reach } : { kind: "save" };
}
