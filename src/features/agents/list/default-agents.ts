import {
  type BroadReachConfirmation,
  callJson,
  confirmationFields,
  type DefaultAgentEntryDto,
} from "@/lib/core/agents";
import { ApiError } from "@/lib/core/api";

/** The 409 refusals of `PUT /default-agents` that have a sentence of their own. */
export const DEFAULT_ENTRY_REFUSALS = [
  "agent_deleted",
  "agent_disabled",
  "blueprint_not_default",
  "agent_not_available_in_every_channel",
  "agent_not_available_in_channel",
  "agent_not_available_to_everyone",
  "agent_not_available_to_user",
  // ADR-0366 — the instance default holds the base modules only.
  "default_agent_base_only",
] as const;
export type DefaultEntryRefusal = (typeof DEFAULT_ENTRY_REFUSALS)[number];

export function defaultEntryRefusalOf(
  error: unknown,
): DefaultEntryRefusal | null {
  if (!(error instanceof ApiError)) return null;
  return DEFAULT_ENTRY_REFUSALS.find((code) => code === error.code) ?? null;
}

/** `anna@example.com` and `user:anna@example.com` both name the user `anna@example.com`. */
export function toUserPrincipal(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  return /^user:/i.test(trimmed)
    ? `user:${trimmed.slice("user:".length)}`
    : `user:${trimmed}`;
}

/** The person of an entry without its `user:` prefix; `null` = everyone. */
export function entryPerson(entry: Pick<DefaultAgentEntryDto, "principal">) {
  return entry.principal?.replace(/^user:/, "") ?? null;
}

export function isInstanceEntry(
  entry: Pick<DefaultAgentEntryDto, "principal" | "channel_type">,
): boolean {
  return entry.principal === null && entry.channel_type === null;
}

function specificity(
  entry: Pick<DefaultAgentEntryDto, "principal" | "channel_type">,
): number {
  return (
    (entry.principal !== null ? 2 : 0) + (entry.channel_type !== null ? 1 : 0)
  );
}

/** Most specific first: the order in which routing applies the rows. */
export function sortDefaultEntries<
  T extends Pick<DefaultAgentEntryDto, "principal" | "channel_type">,
>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => specificity(b) - specificity(a));
}

/**
 * `PUT /v1/admin/default-agents` for any entry, with the answer to the
 * broad-reach refusal (#2054). `lib/core`'s `putDefaultAgentEntry` does not
 * carry `confirmBroadReach`; this is the same request with it.
 */
export async function putDefaultEntry(
  input: {
    principal: string | null;
    channelType: string | null;
    agentSlug: string | null;
  },
  confirmBroadReach: BroadReachConfirmation,
): Promise<void> {
  await callJson("/v1/admin/default-agents", {
    method: "PUT",
    body: JSON.stringify({
      principal: input.principal,
      channel_type: input.channelType,
      agent_slug: input.agentSlug,
      ...confirmationFields(confirmBroadReach),
    }),
  });
}
