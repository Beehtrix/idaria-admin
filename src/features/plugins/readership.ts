import { ApiError } from "@/lib/core/api";

/**
 * The discretion readership of an integration
 * (`GET|PUT|DELETE /admin/discretion/readerships[/:integration]`): who can read
 * at that system what idaria sends there. A tool of the integration that
 * writes, or declares nothing, gets what a turn recalled from another chat only
 * when every reader declared here may read that chat. No declaration: nothing
 * from a chat that not everyone may read, and nothing restricted or classified.
 */

export type Sensitivity = "internal" | "restricted";

export type Readers =
  { kind: "everyone" } | { kind: "set"; ids: readonly string[] };

export type Declaration = {
  sensitivity: Sensitivity;
  readers: Readers;
  acceptsSystems: readonly string[];
  acceptsClassifications: readonly string[];
};

export type Readership = Declaration & {
  integration: string;
  updatedBy: string | null;
  updatedAt: string | null;
};

/** The three reader choices the pane offers. */
export type ReaderChoice = "nobody" | "people" | "everyone";

export type ReadershipDraft = {
  choice: ReaderChoice;
  /** Canonical idaria user ids, separated by commas, spaces or lines. */
  people: string;
  sensitivity: Sensitivity;
  acceptsSystems: string;
  acceptsClassifications: string;
};

export type DraftProblem =
  | { field: "people"; kind: "missing" }
  | {
      field: "people" | "systems" | "classifications";
      kind: "invalid";
      value: string;
    };

const BASE = "/bot-api/v1/admin/discretion/readerships";

// The shapes the kernel accepts. A user id is any string of up to 200
// characters there; the form only splits on whitespace and commas.
const USER_ID = /^[^\s,]{1,200}$/;
const SYSTEM_ID = /^[A-Za-z0-9@._:/-]{1,200}$/;
const CLASSIFICATION = /^[a-z][a-z0-9_-]{0,63}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function strings(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((item): item is string => typeof item === "string")
    : [];
}

function readersOf(raw: unknown): Readers | null {
  if (!isRecord(raw)) return null;
  if (raw["kind"] === "everyone") return { kind: "everyone" };
  if (raw["kind"] === "set") return { kind: "set", ids: strings(raw["ids"]) };
  return null;
}

/** One row of the list; `null` for a row this client cannot read. */
export function parseReadership(raw: unknown): Readership | null {
  if (!isRecord(raw) || typeof raw["integration"] !== "string") return null;
  const readers = readersOf(raw["readers"]);
  if (!readers) return null;
  return {
    integration: raw["integration"],
    sensitivity:
      raw["sensitivity"] === "restricted" ? "restricted" : "internal",
    readers,
    acceptsSystems: strings(raw["acceptsSystems"]),
    acceptsClassifications: strings(raw["acceptsClassifications"]),
    updatedBy: typeof raw["updatedBy"] === "string" ? raw["updatedBy"] : null,
    updatedAt: typeof raw["updatedAt"] === "string" ? raw["updatedAt"] : null,
  };
}

async function failed(response: Response, what: string): Promise<never> {
  const body = await response.text().catch(() => "");
  throw new ApiError(
    response.status,
    `${what} failed: ${String(response.status)}`,
    body,
  );
}

/**
 * The declaration of `integration`, `null` when it has none. A row this
 * client cannot read is an error, never „not declared“.
 */
export async function getReadership(
  integration: string,
): Promise<Readership | null> {
  const response = await fetch(BASE, {
    headers: { accept: "application/json" },
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) return failed(response, "GET discretion/readerships");
  const body: unknown = await response.json();
  const rows = isRecord(body) ? body["readerships"] : undefined;
  if (!Array.isArray(rows)) {
    throw new ApiError(500, "GET discretion/readerships: unexpected answer");
  }
  const row = rows.find(
    (entry: unknown) => isRecord(entry) && entry["integration"] === integration,
  );
  if (row === undefined) return null;
  const parsed = parseReadership(row);
  if (!parsed) {
    throw new ApiError(500, "GET discretion/readerships: unreadable row");
  }
  return parsed;
}

function pathOf(integration: string): string {
  return `${BASE}/${encodeURIComponent(integration)}`;
}

export async function putReadership(
  integration: string,
  declaration: Declaration,
): Promise<void> {
  const response = await fetch(pathOf(integration), {
    method: "PUT",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
    },
    body: JSON.stringify(declaration),
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) return failed(response, "PUT discretion/readerships");
}

export async function deleteReadership(integration: string): Promise<void> {
  const response = await fetch(pathOf(integration), {
    method: "DELETE",
    headers: { accept: "application/json" },
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) return failed(response, "DELETE discretion/readerships");
}

export function readerChoice(readers: Readers): ReaderChoice {
  if (readers.kind === "everyone") return "everyone";
  return readers.ids.length === 0 ? "nobody" : "people";
}

/** The form for a declaration; no declaration starts at „nobody“. */
export function draftOf(readership: Declaration | null): ReadershipDraft {
  if (!readership) {
    return {
      choice: "nobody",
      people: "",
      sensitivity: "internal",
      acceptsSystems: "",
      acceptsClassifications: "",
    };
  }
  return {
    choice: readerChoice(readership.readers),
    people:
      readership.readers.kind === "set"
        ? readership.readers.ids.join("\n")
        : "",
    sensitivity: readership.sensitivity,
    acceptsSystems: readership.acceptsSystems.join(", "),
    acceptsClassifications: readership.acceptsClassifications.join(", "),
  };
}

function split(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,]+/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ].sort();
}

/** The declaration a draft stands for, or the first problem in it. */
export function declarationOf(
  draft: ReadershipDraft,
):
  | { ok: true; declaration: Declaration }
  | { ok: false; problem: DraftProblem } {
  let readers: Readers;
  if (draft.choice === "everyone") readers = { kind: "everyone" };
  else if (draft.choice === "nobody") readers = { kind: "set", ids: [] };
  else {
    const ids = split(draft.people);
    if (ids.length === 0) {
      return { ok: false, problem: { field: "people", kind: "missing" } };
    }
    const bad = ids.find((id) => !USER_ID.test(id));
    if (bad !== undefined) {
      return {
        ok: false,
        problem: { field: "people", kind: "invalid", value: bad },
      };
    }
    readers = { kind: "set", ids };
  }
  const acceptsSystems = split(draft.acceptsSystems);
  const badSystem = acceptsSystems.find((id) => !SYSTEM_ID.test(id));
  if (badSystem !== undefined) {
    return {
      ok: false,
      problem: { field: "systems", kind: "invalid", value: badSystem },
    };
  }
  const acceptsClassifications = split(draft.acceptsClassifications);
  const badClass = acceptsClassifications.find((c) => !CLASSIFICATION.test(c));
  if (badClass !== undefined) {
    return {
      ok: false,
      problem: { field: "classifications", kind: "invalid", value: badClass },
    };
  }
  return {
    ok: true,
    declaration: {
      sensitivity: draft.sensitivity,
      readers,
      acceptsSystems,
      acceptsClassifications,
    },
  };
}

/**
 * True when `after` lets something reach a system that `before` kept back:
 * a first declaration, fewer readers to check a chat against, a newly
 * accepted system or classification, or a restricted system made internal.
 */
export function widens(
  before: Declaration | null,
  after: Declaration,
): boolean {
  if (!before) return true;
  if (after.readers.kind === "set") {
    if (before.readers.kind === "everyone") return true;
    const required = new Set(after.readers.ids);
    if (before.readers.ids.some((id) => !required.has(id))) return true;
  }
  const systems = new Set(before.acceptsSystems);
  if (after.acceptsSystems.some((id) => !systems.has(id))) return true;
  const classes = new Set(before.acceptsClassifications);
  if (after.acceptsClassifications.some((c) => !classes.has(c))) return true;
  return (
    before.sensitivity === "restricted" && after.sensitivity === "internal"
  );
}

/**
 * True when removing the declaration lets something reach other systems: a
 * system with no declaration counts as internal, so what a restricted system
 * returns then goes to every other integration.
 */
export function removalWidens(before: Declaration | null): boolean {
  return before?.sensitivity === "restricted";
}
