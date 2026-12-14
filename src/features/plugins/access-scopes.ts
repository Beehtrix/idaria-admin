import type { DirectoryPerson, PluginGrantsView } from "@/lib/core/api";

import { isRevisionReadable } from "./grants-selection";

/**
 * ADR 0424 — access scopes on the plugin's consent surface
 * (`GET|PUT /admin/runtime/installed/:id/grants`). A plugin declares what
 * needs protecting; the administrator binds each scope to people (`user:…`) and
 * groups (`group:<key>`, a Conductor group). Administrators hold every scope;
 * a scope nobody is bound to admits administrators only.
 */

/** Admin text of a scope, as a locale map (`{ en, de }`). */
export type ScopeText = Readonly<Record<string, string>>;

export type DeclaredScope = {
  id: string;
  label: ScopeText;
  reason: ScopeText;
};

export type ScopeBindings = {
  scope: string;
  /** Canonical principals, sorted. */
  principals: readonly string[];
};

export type AccessScopeConsent = {
  declared: readonly DeclaredScope[];
  /** One entry per declared scope, in declaration order. */
  granted: readonly ScopeBindings[];
  /** Bindings whose scope the plugin no longer declares. Not in effect. */
  orphaned: readonly ScopeBindings[];
  /** The bindings could not be read: `granted` and `orphaned` say nothing. */
  unreadable: boolean;
  /** This instance cannot hold bindings (no database): every scope admits
   *  administrators only and nothing can be bound. */
  unavailable: boolean;
};

/** Scope id → principals. A map: a scope id is the plugin's text. */
export type BindingDraft = ReadonlyMap<string, readonly string[]>;

/** The fields ADR 0424 adds to the grants view; absent on an older kernel. */
type ViewWithScopes = {
  declared: { access_scopes?: unknown };
  granted: { access_scopes?: unknown };
  orphaned_access_scopes?: unknown;
  access_scopes_unreadable?: unknown;
  access_scopes_unavailable?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOf(raw: unknown): ScopeText {
  if (typeof raw === "string") return { en: raw };
  if (!isRecord(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

function declaredOf(raw: unknown): DeclaredScope[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry: unknown) =>
    isRecord(entry) && typeof entry.id === "string" && entry.id !== ""
      ? [
          {
            id: entry.id,
            label: textOf(entry.label),
            reason: textOf(entry.reason),
          },
        ]
      : [],
  );
}

function bindingsOf(raw: unknown): ScopeBindings[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry: unknown) =>
    isRecord(entry) &&
    typeof entry.scope === "string" &&
    Array.isArray(entry.principals)
      ? [
          {
            scope: entry.scope,
            principals: entry.principals
              .filter((p: unknown): p is string => typeof p === "string")
              .sort(),
          },
        ]
      : [],
  );
}

/**
 * The access-scope half of the grants view, or `null` when the kernel does
 * not report access scopes (a kernel before ADR 0424).
 */
export function accessScopesOf(
  view: PluginGrantsView,
): AccessScopeConsent | null {
  const raw = view as PluginGrantsView & ViewWithScopes;
  if (raw.declared.access_scopes === undefined) return null;
  const declared = declaredOf(raw.declared.access_scopes);
  const unreadable = raw.access_scopes_unreadable === true;
  const unavailable = raw.access_scopes_unavailable === true;
  const empty = unreadable || unavailable;
  const stored = new Map(
    bindingsOf(raw.granted.access_scopes).map((b) => [b.scope, b.principals]),
  );
  return {
    declared,
    granted: declared.map((scope) => ({
      scope: scope.id,
      principals: empty ? [] : (stored.get(scope.id) ?? []),
    })),
    orphaned: empty ? [] : bindingsOf(raw.orphaned_access_scopes),
    unreadable,
    unavailable,
  };
}

/**
 * The catalog entry's `permissions_summary` names scopes (ADR 0424); the
 * core type predates them, so it is read loosely.
 */
export function declaresAccessScopes(summary: object): boolean {
  const scopes = (summary as { access_scopes?: unknown }).access_scopes;
  return Array.isArray(scopes) && scopes.length > 0;
}

/** Bindings can be neither read nor changed here. */
export function isLocked(consent: AccessScopeConsent): boolean {
  return consent.unreadable || consent.unavailable;
}

/** Whether the plugin page has anything to show about access scopes. */
export function showsAccessScopes(consent: AccessScopeConsent | null): boolean {
  return (
    consent !== null &&
    (consent.declared.length > 0 || consent.orphaned.length > 0)
  );
}

/**
 * The text for `locale`: the exact locale, then its language, then English,
 * then whatever the plugin wrote.
 */
export function localizedText(text: ScopeText, locale: string): string {
  const language = locale.split("-")[0] ?? locale;
  return (
    text[locale] ?? text[language] ?? text.en ?? Object.values(text)[0] ?? ""
  );
}

export function draftOf(consent: AccessScopeConsent): BindingDraft {
  return new Map(consent.granted.map((b) => [b.scope, [...b.principals]]));
}

/** `draft` with `principal` bound to `scope`; a duplicate changes nothing. */
export function withPrincipal(
  draft: BindingDraft,
  scope: string,
  principal: string,
): BindingDraft {
  const current = draft.get(scope) ?? [];
  if (current.includes(principal)) return draft;
  return new Map([...draft, [scope, [...current, principal].sort()]]);
}

export function withoutPrincipal(
  draft: BindingDraft,
  scope: string,
  principal: string,
): BindingDraft {
  const current = draft.get(scope) ?? [];
  return new Map([...draft, [scope, current.filter((p) => p !== principal)]]);
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  const left = [...a].sort();
  const right = [...b].sort();
  return left.length === right.length && left.every((p, i) => p === right[i]);
}

/** The draft differs from what is bound. */
export function bindingsChanged(
  consent: AccessScopeConsent,
  draft: BindingDraft,
): boolean {
  return consent.granted.some(
    (b) => !sameList(b.principals, draft.get(b.scope) ?? []),
  );
}

/**
 * The `access_scopes` body: the COMPLETE set, every declared scope with its
 * principals. A scope left out loses its bindings, so orphaned bindings go
 * with every save (the kernel's rule).
 */
export function accessScopesBody(
  consent: AccessScopeConsent,
  draft: BindingDraft,
): Record<string, string[]> {
  return Object.fromEntries(
    consent.declared.map((scope) => [
      scope.id,
      [...(draft.get(scope.id) ?? [])].sort(),
    ]),
  );
}

/**
 * The PUT body: the complete bindings with the revision of the view they
 * were made on (idaria-admin#51); an older kernel without one saves
 * unchecked.
 */
export function accessScopesRequest(
  view: PluginGrantsView,
  consent: AccessScopeConsent,
  draft: BindingDraft,
): { access_scopes: Record<string, string[]>; expected_revision?: string } {
  const revision = view.revision;
  return {
    access_scopes: accessScopesBody(consent, draft),
    ...(typeof revision === "string" && revision !== ""
      ? { expected_revision: revision }
      : {}),
  };
}

/**
 * What „Speichern“ does:
 * - `blocked`: the button is off (stale or unreadable view, no change);
 * - `save`: it writes the complete set.
 */
export type AccessSaveGate =
  | {
      kind: "blocked";
      reason:
        | "revision_unreadable"
        | "bindings_unreadable"
        | "bindings_unavailable"
        | "unchanged";
    }
  | { kind: "save" };

export function accessSaveGate(
  view: PluginGrantsView,
  consent: AccessScopeConsent,
  draft: BindingDraft,
): AccessSaveGate {
  if (!isRevisionReadable(view)) {
    return { kind: "blocked", reason: "revision_unreadable" };
  }
  // Saving the complete set on top of bindings that could not be read
  // would unbind everyone.
  if (consent.unreadable) {
    return { kind: "blocked", reason: "bindings_unreadable" };
  }
  if (consent.unavailable) {
    return { kind: "blocked", reason: "bindings_unavailable" };
  }
  if (!bindingsChanged(consent, draft) && consent.orphaned.length === 0) {
    return { kind: "blocked", reason: "unchanged" };
  }
  return { kind: "save" };
}

const EMAIL_PATTERN = /^[^\s@:]+@[^\s@]+\.[^\s@]+$/;
const USER_PREFIX = "user:";
const GROUP_PREFIX = "group:";

/**
 * A person as availability names them (ADR-0110): `user:<e-mail>`, lower
 * case, as the kernel canonicalises it.
 */
export function personPrincipal(person: DirectoryPerson): string | null {
  const mail = (person.mail ?? person.upn ?? "").trim();
  return EMAIL_PATTERN.test(mail)
    ? `${USER_PREFIX}${mail.toLowerCase()}`
    : null;
}

/**
 * A person typed in: an e-mail address, or a `user:…` reference as
 * availability shows it (`user:<kind>:<id>` for a channel user without one).
 */
export function typedPersonPrincipal(raw: string): string | null {
  const value = raw.trim();
  if (EMAIL_PATTERN.test(value)) return `${USER_PREFIX}${value.toLowerCase()}`;
  if (value.toLowerCase().startsWith(USER_PREFIX)) {
    const ref = value.slice(USER_PREFIX.length).trim();
    return ref === "" || /\s/.test(ref)
      ? null
      : `${USER_PREFIX}${ref.toLowerCase()}`;
  }
  return null;
}

export function groupPrincipal(key: string): string {
  return `${GROUP_PREFIX}${key}`;
}

export type PrincipalRef =
  | { kind: "person"; ref: string }
  | { kind: "group"; key: string }
  | { kind: "other"; raw: string };

export function principalRef(principal: string): PrincipalRef {
  if (principal.startsWith(USER_PREFIX)) {
    return { kind: "person", ref: principal.slice(USER_PREFIX.length) };
  }
  if (principal.startsWith(GROUP_PREFIX)) {
    return { kind: "group", key: principal.slice(GROUP_PREFIX.length) };
  }
  return { kind: "other", raw: principal };
}
