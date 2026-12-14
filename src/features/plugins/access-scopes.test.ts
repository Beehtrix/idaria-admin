import { describe, expect, it } from "vitest";

import type { DirectoryPerson, PluginGrantsView } from "@/lib/core/api";

import {
  accessSaveGate,
  accessScopesOf,
  accessScopesRequest,
  declaresAccessScopes,
  draftOf,
  localizedText,
  personPrincipal,
  principalRef,
  showsAccessScopes,
  typedPersonPrincipal,
  withoutPrincipal,
  withPrincipal,
} from "./access-scopes";

function view(extra: Record<string, unknown> = {}): PluginGrantsView {
  const { declared, granted, ...rest } = extra as {
    declared?: Record<string, unknown>;
    granted?: Record<string, unknown>;
  };
  return {
    id: "p",
    declared: {
      sql: null,
      public_paths: [],
      optional_requires: [],
      ...declared,
    },
    granted: { sql: false, sql_ledger: null, public_paths: [], ...granted },
    state: "active",
    missing: [],
    orphaned_public_paths: [],
    last_activation_error: null,
    last_activation_error_at: null,
    revision: "r1",
    ...rest,
  } as PluginGrantsView;
}

const ABSENCES = {
  id: "hr.absences",
  label: { en: "Absences", de: "Abwesenheiten" },
  reason: { en: "Who is absent.", de: "Wer abwesend ist." },
};
const PAYROLL = { id: "hr.payroll", label: "Payroll", reason: "Pay slips." };

function scoped(extra: Record<string, unknown> = {}) {
  return view({
    declared: { access_scopes: [ABSENCES, PAYROLL] },
    granted: {
      access_scopes: [
        { scope: "hr.absences", principals: ["user:b@x.de", "group:hr"] },
        { scope: "hr.payroll", principals: [] },
      ],
    },
    orphaned_access_scopes: [],
    ...extra,
  });
}

describe("accessScopesOf", () => {
  it("is null on a kernel that does not report access scopes", () => {
    expect(accessScopesOf(view())).toBeNull();
    expect(showsAccessScopes(accessScopesOf(view()))).toBe(false);
  });

  it("reads declared scopes, a bare string as English, bindings sorted", () => {
    const consent = accessScopesOf(scoped());
    expect(consent?.declared[1]?.label).toEqual({ en: "Payroll" });
    expect(consent?.granted).toEqual([
      { scope: "hr.absences", principals: ["group:hr", "user:b@x.de"] },
      { scope: "hr.payroll", principals: [] },
    ]);
    expect(showsAccessScopes(consent)).toBe(true);
  });

  it("shows orphaned bindings even when nothing is declared", () => {
    const consent = accessScopesOf(
      view({
        declared: { access_scopes: [] },
        granted: { access_scopes: [] },
        orphaned_access_scopes: [{ scope: "old", principals: ["group:x"] }],
      }),
    );
    expect(consent?.orphaned).toEqual([
      { scope: "old", principals: ["group:x"] },
    ]);
    expect(showsAccessScopes(consent)).toBe(true);
  });

  it("says nothing about bindings it could not read", () => {
    const consent = accessScopesOf(
      scoped({
        access_scopes_unreadable: true,
        orphaned_access_scopes: [{ scope: "old", principals: ["group:x"] }],
      }),
    );
    expect(consent?.unreadable).toBe(true);
    expect(consent?.granted.every((b) => b.principals.length === 0)).toBe(true);
    expect(consent?.orphaned).toEqual([]);
  });

  it("keeps a scope id that is an Object.prototype name", () => {
    const consent = accessScopesOf(
      view({
        declared: {
          access_scopes: [{ id: "constructor", label: "C", reason: "R" }],
        },
        granted: { access_scopes: [] },
      }),
    );
    const draft = draftOf(consent!);
    expect(draft.get("constructor")).toEqual([]);
    expect(
      accessScopesRequest(
        view(),
        consent!,
        withPrincipal(draft, "constructor", "group:a"),
      ),
    ).toEqual({
      access_scopes: { constructor: ["group:a"] },
      expected_revision: "r1",
    });
  });
});

describe("an instance that cannot hold bindings", () => {
  const grants = scoped({
    access_scopes_unavailable: true,
    orphaned_access_scopes: [{ scope: "old", principals: ["group:x"] }],
  });
  const consent = accessScopesOf(grants)!;

  it("reads every scope as unbound and nothing as orphaned", () => {
    expect(consent.unavailable).toBe(true);
    expect(consent.unreadable).toBe(false);
    expect(consent.granted.every((b) => b.principals.length === 0)).toBe(true);
    expect(consent.orphaned).toEqual([]);
  });

  it("does not save", () => {
    expect(
      accessSaveGate(
        grants,
        consent,
        withPrincipal(draftOf(consent), "hr.payroll", "group:a"),
      ),
    ).toEqual({ kind: "blocked", reason: "bindings_unavailable" });
  });

  it("is unchanged on a kernel without the field", () => {
    expect(accessScopesOf(scoped())?.unavailable).toBe(false);
  });
});

describe("the draft and the save", () => {
  const grants = scoped();
  const consent = accessScopesOf(grants)!;

  it("is unchanged until a principal is added or removed", () => {
    const draft = draftOf(consent);
    expect(accessSaveGate(grants, consent, draft)).toEqual({
      kind: "blocked",
      reason: "unchanged",
    });
    expect(withPrincipal(draft, "hr.absences", "group:hr")).toBe(draft);
    const added = withPrincipal(draft, "hr.payroll", "group:finance");
    expect(accessSaveGate(grants, consent, added)).toEqual({ kind: "save" });
    const back = withoutPrincipal(added, "hr.payroll", "group:finance");
    expect(accessSaveGate(grants, consent, back).kind).toBe("blocked");
  });

  it("sends the complete set of every declared scope with the revision", () => {
    const draft = withoutPrincipal(
      withPrincipal(draftOf(consent), "hr.payroll", "user:a@x.de"),
      "hr.absences",
      "group:hr",
    );
    expect(accessScopesRequest(grants, consent, draft)).toEqual({
      access_scopes: {
        "hr.absences": ["user:b@x.de"],
        "hr.payroll": ["user:a@x.de"],
      },
      expected_revision: "r1",
    });
  });

  it("saves to drop orphaned bindings, which the body leaves out", () => {
    const withOrphan = scoped({
      orphaned_access_scopes: [{ scope: "old", principals: ["group:x"] }],
    });
    const orphaned = accessScopesOf(withOrphan)!;
    const draft = draftOf(orphaned);
    expect(accessSaveGate(withOrphan, orphaned, draft)).toEqual({
      kind: "save",
    });
    expect(
      Object.keys(
        accessScopesRequest(withOrphan, orphaned, draft).access_scopes,
      ),
    ).toEqual(["hr.absences", "hr.payroll"]);
  });

  it("does not save on unreadable bindings or an unreadable revision", () => {
    const unreadable = scoped({ access_scopes_unreadable: true });
    const blind = accessScopesOf(unreadable)!;
    expect(
      accessSaveGate(
        unreadable,
        blind,
        withPrincipal(draftOf(blind), "hr.payroll", "group:a"),
      ),
    ).toEqual({ kind: "blocked", reason: "bindings_unreadable" });
    const stale = scoped({ revision: null });
    expect(
      accessSaveGate(
        stale,
        consent,
        withPrincipal(draftOf(consent), "hr.payroll", "group:a"),
      ),
    ).toEqual({ kind: "blocked", reason: "revision_unreadable" });
  });

  it("sends no revision for an older kernel", () => {
    const older = scoped({ revision: undefined });
    expect(
      accessScopesRequest(older, consent, draftOf(consent)),
    ).not.toHaveProperty("expected_revision");
  });
});

describe("people and groups", () => {
  const person = (mail: string | null, upn: string | null) =>
    ({ mail, upn }) as DirectoryPerson;

  it("binds a directory person by lower-case e-mail, else by UPN", () => {
    expect(personPrincipal(person("Mara.K@Byte5.de", null))).toBe(
      "user:mara.k@byte5.de",
    );
    expect(personPrincipal(person(null, "x@y.de"))).toBe("user:x@y.de");
    expect(personPrincipal(person(null, null))).toBeNull();
  });

  it("takes a typed e-mail or user reference, nothing else", () => {
    expect(typedPersonPrincipal(" A@B.de ")).toBe("user:a@b.de");
    expect(typedPersonPrincipal("user:Teams:29:abc")).toBe("user:teams:29:abc");
    expect(typedPersonPrincipal("group:hr")).toBeNull();
    expect(typedPersonPrincipal("user:")).toBeNull();
    expect(typedPersonPrincipal("user:a b")).toBeNull();
    expect(typedPersonPrincipal("mara")).toBeNull();
  });

  it("tells people from groups", () => {
    expect(principalRef("user:a@b.de")).toEqual({
      kind: "person",
      ref: "a@b.de",
    });
    expect(principalRef("group:hr")).toEqual({ kind: "group", key: "hr" });
    expect(principalRef("x")).toEqual({ kind: "other", raw: "x" });
  });
});

describe("texts and the catalog", () => {
  it("picks the locale, its language, English, then anything", () => {
    expect(localizedText(ABSENCES.label, "de")).toBe("Abwesenheiten");
    expect(localizedText(ABSENCES.label, "de-AT")).toBe("Abwesenheiten");
    expect(localizedText({ en: "Absences" }, "de")).toBe("Absences");
    expect(localizedText({ fr: "Absences" }, "de")).toBe("Absences");
    expect(localizedText({}, "de")).toBe("");
  });

  it("knows from the catalog whether the plugin declares scopes", () => {
    expect(declaresAccessScopes({ access_scopes: [ABSENCES] })).toBe(true);
    expect(declaresAccessScopes({ access_scopes: [] })).toBe(false);
    expect(declaresAccessScopes({})).toBe(false);
  });
});
