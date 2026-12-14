import {
  agentAvatarImageUrl,
  getAgentIdentity,
} from "@/lib/core/agent-identity";
import {
  type AdminAgentDto,
  callJson,
  isModeratorAgent,
  revisionField,
} from "@/lib/core/agents";
import {
  type ConsultationGrantDto,
  getAgentConsultation,
} from "@/lib/core/consultation";

import type { McpServerInfo } from "./canvas-model";

/** Every registered MCP server, as far as the canvas shows it. */
export async function listCanvasMcpServers(): Promise<McpServerInfo[]> {
  const { servers } = await callJson<{
    servers?: Array<{
      id?: unknown;
      name?: unknown;
      status?: unknown;
      endpoint?: unknown;
    }>;
  }>("/v1/admin/mcp-servers");
  return (servers ?? []).flatMap((server) =>
    typeof server.id === "string" && typeof server.name === "string"
      ? [
          {
            id: server.id,
            name: server.name,
            status: typeof server.status === "string" ? server.status : "",
            endpoint:
              typeof server.endpoint === "string" ? server.endpoint : null,
          },
        ]
      : [],
  );
}

export type CanvasConsultations = {
  grants: ConsultationGrantDto[];
  /** Agents whose consultation could not be read: their lines are missing. */
  failed: string[];
};

/**
 * The directed consultation grants of every standard agent. One read per
 * agent; each fails alone, so one agent never hides the lines of the others.
 */
export async function loadCanvasConsultations(
  agents: readonly AdminAgentDto[],
): Promise<CanvasConsultations> {
  const results = await Promise.all(
    agents
      .filter((agent) => !isModeratorAgent(agent))
      .map((agent) =>
        getAgentConsultation(agent.slug)
          .then((state) => ({ slug: agent.slug, grants: state.consults }))
          .catch(() => ({ slug: agent.slug, grants: null })),
      ),
  );
  return {
    grants: results.flatMap((result) => result.grants ?? []),
    failed: results
      .filter((result) => result.grants === null)
      .map((result) => result.slug),
  };
}

/** The longest area the kernel takes (codepoints, after trimming). */
export const AREA_MAX = 60;

/**
 * Files an agent under an area of the org chart; `null` = no area. Ordering
 * only: an area grants nothing and routes nothing. Carries the revision it
 * was read at (ADR 0277); a stale one answers 409.
 */
export async function saveAgentArea(
  slug: string,
  area: string | null,
  expectedRevision: number | undefined,
): Promise<void> {
  await callJson(`/v1/admin/agents/${encodeURIComponent(slug)}/area`, {
    method: "PUT",
    body: JSON.stringify({ area, ...revisionField(expectedRevision) }),
  });
}

/** Areas the instance already uses, for picking instead of retyping. */
export function knownAreas(agents: readonly AdminAgentDto[]): string[] {
  return [
    ...new Set(
      agents.flatMap((agent) => {
        const area = (agent as { area?: unknown }).area;
        return typeof area === "string" && area.trim() !== ""
          ? [area.trim()]
          : [];
      }),
    ),
  ].sort((a, b) => a.localeCompare(b));
}

/** `false` on a kernel that predates areas: it does not send the field. */
export function reportsArea(agent: AdminAgentDto | undefined): boolean {
  return agent !== undefined && "area" in agent;
}

/** What makes an agent's card a person's card. */
export type CanvasIdentity = {
  /** Ready-to-use picture URL; `null` = the card shows initials. */
  avatarUrl: string | null;
  /** The agent's role in a line, as its identity states it. */
  shortDescription: string | null;
  /** The agent's own colour (`#RRGGBB`), set on its identity; else `null`. */
  accentColor: string | null;
};

export type CanvasIdentities = {
  bySlug: ReadonlyMap<string, CanvasIdentity>;
  /** Agents whose identity could not be read: their cards show initials. */
  failed: string[];
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

type IdentityFields = {
  short_description?: unknown;
  accent_color?: unknown;
  avatar?: unknown;
};

function toIdentity(fields: IdentityFields): CanvasIdentity {
  const { short_description: role, accent_color: color, avatar } = fields;
  const picture = avatar as { etag?: unknown; url?: unknown } | null;
  return {
    avatarUrl:
      picture &&
      typeof picture.etag === "string" &&
      typeof picture.url === "string"
        ? agentAvatarImageUrl({ etag: picture.etag, url: picture.url })
        : null,
    shortDescription: (typeof role === "string" && role.trim()) || null,
    accentColor:
      typeof color === "string" && HEX_COLOR.test(color) ? color : null,
  };
}

/** The identity the agents list carries; `undefined` on an older kernel. */
export function listedIdentity(
  agent: AdminAgentDto,
): CanvasIdentity | undefined {
  const identity = (agent as { identity?: unknown }).identity;
  return typeof identity === "object" && identity !== null
    ? toIdentity(identity)
    : undefined;
}

/**
 * Picture, role and colour of every agent. Read from the agents list; only
 * for an agent whose row carries no identity (an older kernel) the identity
 * route is asked, one read per agent, each failing alone.
 */
export async function loadCanvasIdentities(
  agents: readonly AdminAgentDto[],
): Promise<CanvasIdentities> {
  const results = await Promise.all(
    agents.map(async (agent) => {
      const listed = listedIdentity(agent);
      if (listed) return { slug: agent.slug, identity: listed };
      return getAgentIdentity(agent.slug)
        .then(({ identity, resolved }) => ({
          slug: agent.slug,
          identity: toIdentity({ ...resolved, avatar: identity.avatar }),
        }))
        .catch(() => ({ slug: agent.slug, identity: null }));
    }),
  );
  return {
    bySlug: new Map(
      results.flatMap((result) =>
        result.identity ? [[result.slug, result.identity] as const] : [],
      ),
    ),
    failed: results
      .filter((result) => result.identity === null)
      .map((result) => result.slug),
  };
}
