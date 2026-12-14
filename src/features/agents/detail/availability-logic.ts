import {
  type AgentAvailability,
  isPrincipal,
} from "@/lib/core/agent-availability";
import {
  type BroadReachConfirmation,
  callJson,
  confirmationFields,
  revisionField,
} from "@/lib/core/agents";

/** "teams, web,teams" → ["teams", "web"]. */
export function parseChannelList(raw: string): string[] {
  return [
    ...new Set(
      raw
        .split(",")
        .map((channel) => channel.trim())
        .filter((channel) => channel.length > 0),
    ),
  ];
}

export type PrincipalAdd =
  { ok: true; next: AgentAvailability } | { ok: false; reason: "invalid" };

/** Add a `user:…`/`group:…` entry; a duplicate leaves the value as it is. */
export function addPrincipal(
  value: AgentAvailability,
  raw: string,
): PrincipalAdd {
  const principal = raw.trim();
  if (!isPrincipal(principal)) return { ok: false, reason: "invalid" };
  if (value.principals.includes(principal)) return { ok: true, next: value };
  return {
    ok: true,
    next: { ...value, principals: [...value.principals, principal] },
  };
}

export function sameAvailability(
  a: AgentAvailability,
  b: AgentAvailability,
): boolean {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

function normalize(a: AgentAvailability): AgentAvailability {
  return {
    everyone: a.everyone,
    channels: a.channels === null ? null : [...a.channels].sort(),
    principals: [...a.principals].sort(),
  };
}

// Not in `lib/core`: the core client sends no `expected_revision` and has no
// read of the revision (availability has no GET of its own, ADR 0277).

/** `GET /v1/admin/agents/:slug/config-revisions` — a missing key is 0. */
export async function getConfigRevisions(
  slug: string,
): Promise<Readonly<Record<string, number>>> {
  const res = await callJson<{ revisions?: unknown }>(
    `/v1/admin/agents/${encodeURIComponent(slug)}/config-revisions`,
  );
  const raw = res?.revisions;
  if (typeof raw !== "object" || raw === null) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number",
    ),
  );
}

export async function saveAvailability(
  slug: string,
  availability: AgentAvailability,
  expectedRevision: number | undefined,
  /** The administrator confirmed what a lead for everyone opens through its team. */
  confirmBroadReach: BroadReachConfirmation = false,
): Promise<{ revision?: number }> {
  return callJson<{ revision?: number }>(
    `/v1/admin/agents/${encodeURIComponent(slug)}/availability`,
    {
      method: "PUT",
      body: JSON.stringify({
        ...availability,
        ...revisionField(expectedRevision),
        ...confirmationFields(confirmBroadReach),
      }),
    },
  );
}
