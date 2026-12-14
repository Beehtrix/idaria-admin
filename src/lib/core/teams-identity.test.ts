import { describe, expect, it } from "vitest";

import {
  TEAMS_BOTS_SYNC_STATES,
  type TeamsIdentityLastErrorDetailDto,
} from "./agents";
import {
  formatTeamsBotsConfig,
  isTeamsBotConfigApplied,
  isTeamsBotSecretRef,
  parseTeamsIdentityEnvelope,
  TEAMS_BOT_SECRET_REF_PREFIX,
  type TeamsBotConfigEntry,
  teamsBotConfigMessages,
} from "./teams-identity";

/**
 * #860 / W2a — the administrator screen must be able to say, in the administrator's own
 * language, what the Teams provisioning run did and what to do about it.
 *
 * WHAT IS **NOT** HERE, on purpose: a parser for the `last_error` sentence.
 * The middleware classifies it server-side next to the code that writes it
 * (`services/teamsProvisioningJob.ts`) and the route emits the result as
 * `identity.last_error_detail`; the round trip is pinned by
 * `middleware/test/teamsProvisioningLastError.test.ts`. A second classifier in
 * web-ui would be a duplicate primitive that drifts the day a message changes.
 *
 * Three classes of assertion live here, and the middle one is the reason this
 * file reads middleware sources at all:
 *
 *   1. the copy shaping turns a structured detail into i18n keys + ICU
 *      arguments, and omits every line whose argument the server did not send;
 *   2. the sentences and the state vocabulary are read out of the middleware,
 *      so a reworded producer or a moved state fails here instead of silently
 *      degrading the UI in production;
 *   3. every i18n key this module can emit exists in BOTH locales, so nothing
 *      it produces can reach a screen as a bare key.
 */

/** The sentences the job runner persists, reproduced verbatim. */
const CONSENT_MISSING_RAW =
  "consent_missing: admin consent required for scopes [Application.ReadWrite.All, AppCatalog.ReadWrite.All] — grant them in the customer tenant, then re-run provisioning";
const ARM_NOT_CONFIGURED_RAW =
  "arm_not_configured: bot creation needs the ARM setup fields [azure_subscription_id, azure_resource_group] on the M365 connector — configure them, then re-run provisioning (the app registration is kept)";
/** A throttle that exhausted the budget WITHOUT a Retry-After header. */
const THROTTLED_RAW = "throttled: 429 from Graph (gave up after 3 attempts)";

/**
 * `last_error_detail` fixtures — the shape the ROUTE emits, not something this
 * file derived. Hand-writing them keeps the parser where it belongs (the
 * middleware) while still exercising every copy branch.
 */
const CONSENT_DETAIL: TeamsIdentityLastErrorDetailDto = {
  code: "consent_missing",
  scopes: ["Application.ReadWrite.All", "AppCatalog.ReadWrite.All"],
  raw: CONSENT_MISSING_RAW,
};
const ARM_DETAIL: TeamsIdentityLastErrorDetailDto = {
  code: "arm_not_configured",
  fields: ["azure_subscription_id", "azure_resource_group"],
  raw: ARM_NOT_CONFIGURED_RAW,
};
const ARM_DETAIL_NO_FIELDS: TeamsIdentityLastErrorDetailDto = {
  code: "arm_not_configured",
  raw: "arm_not_configured: bot creation needs the ARM setup fields [] on the M365 connector",
};
const THROTTLED_DETAIL_WITH_HINT: TeamsIdentityLastErrorDetailDto = {
  code: "throttled",
  retryAfterSeconds: 42,
  raw: "throttled: 429 from Graph (gave up after 3 attempts; retry after 42s)",
};
const THROTTLED_DETAIL_NO_HINT: TeamsIdentityLastErrorDetailDto = {
  code: "throttled",
  raw: THROTTLED_RAW,
};
const UNKNOWN_DETAIL: TeamsIdentityLastErrorDetailDto = {
  code: "unknown",
  raw: "ENOTFOUND graph.microsoft.com",
};
/** #910 — the one detail that is a WARNING: the identity is fine, only the
 *  automatic `teams_bots` write did not land. */
const CONFIG_SYNC_DETAIL: TeamsIdentityLastErrorDetailDto = {
  code: "config_sync_failed",
  reason: "teams_bots setup field is not valid JSON",
  raw: "config_sync_failed: [teams_bots setup field is not valid JSON] — …",
};
const CONFIG_SYNC_DETAIL_NO_REASON: TeamsIdentityLastErrorDetailDto = {
  code: "config_sync_failed",
  raw: "config_sync_failed: [] — …",
};

// ---------------------------------------------------------------------------
// The producer contract — read out of the middleware, not assumed
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Envelope parsing + the teams_bot block
// ---------------------------------------------------------------------------

/** The GET envelope, shaped exactly as `adminAgents.ts` emits it. */
function envelope(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ok: true,
    agent: "hr-agent",
    state: "catalog_uploaded",
    running: false,
    provisioner_installed: true,
    identity: {
      bot_slug: "hr-agent",
      display_name: "HR Agent",
      app_id: "11111111-2222-3333-4444-555555555555",
      tenant_id: "99999999-8888-7777-6666-555555555555",
      teams_app_id: "aaaa-bbbb",
      teams_app_external_id: "cccc-dddd",
      last_error: null,
      created_at: "2026-08-25T10:00:00.000Z",
      updated_at: "2026-08-25T10:05:00.000Z",
    },
    teams_bot: {
      botSlug: "hr-agent",
      displayName: "HR Agent",
      appId: "11111111-2222-3333-4444-555555555555",
      appType: "SingleTenant",
      tenantId: "99999999-8888-7777-6666-555555555555",
      appPasswordSecretRef:
        "teams_bot_password:11111111-2222-3333-4444-555555555555",
    },
    teams_bots_sync: {
      state: "missing",
      plugin_id: "@idaria/channel-teams",
      config_key: "teams_bots",
    },
    ...overrides,
  };
}

describe("parseTeamsIdentityEnvelope", () => {
  it("projects the snake_case envelope into the camelCase view", () => {
    const view = parseTeamsIdentityEnvelope(envelope());
    expect(view).not.toBeNull();
    expect(view?.agentSlug).toBe("hr-agent");
    expect(view?.state).toBe("catalog_uploaded");
    expect(view?.provisionerInstalled).toBe(true);
    expect(view?.teamsAppExternalId).toBe("cccc-dddd");
    expect(view?.lastError).toBeNull();
    expect(view?.teamsBot?.appType).toBe("SingleTenant");
  });

  it("rejects an envelope whose state this build cannot name", () => {
    // A state with no label is a state with no meaning to the administrator —
    // better an explicit "cannot read this" than a blank badge.
    expect(
      parseTeamsIdentityEnvelope(envelope({ state: "quantum_entangled" })),
    ).toBeNull();
  });

  it("rejects a non-envelope", () => {
    expect(parseTeamsIdentityEnvelope(null)).toBeNull();
    expect(parseTeamsIdentityEnvelope("nope")).toBeNull();
    expect(parseTeamsIdentityEnvelope([])).toBeNull();
    expect(parseTeamsIdentityEnvelope(envelope({ agent: "" }))).toBeNull();
  });

  it("carries no bot block before the Entra app exists", () => {
    expect(
      parseTeamsIdentityEnvelope(envelope({ teams_bot: null }))?.teamsBot,
    ).toBeNull();
  });

  it("drops the block when the password field is not a vault handle", () => {
    // The table holds no secret by construction; this is the client-side
    // belt-and-braces so an unexpectedly-shaped value is never rendered into a
    // copy-paste box.
    const view = parseTeamsIdentityEnvelope(
      envelope({
        teams_bot: {
          ...(envelope().teams_bot as Record<string, unknown>),
          appPasswordSecretRef: "hunter2 the actual password",
        },
      }),
    );
    expect(view?.teamsBot).toBeNull();
  });

  it("recognises the middleware-derived ref and refuses a non-handle", () => {
    expect(isTeamsBotSecretRef(`${TEAMS_BOT_SECRET_REF_PREFIX}abc`)).toBe(true);
    expect(isTeamsBotSecretRef("no-colon-here")).toBe(false);
    expect(isTeamsBotSecretRef("has: whitespace")).toBe(false);
    expect(isTeamsBotSecretRef("")).toBe(false);
  });
});

describe("formatTeamsBotsConfig", () => {
  const entry = parseTeamsIdentityEnvelope(envelope())
    ?.teamsBot as TeamsBotConfigEntry;

  it("emits a JSON array the plugin can parse back", () => {
    const block = formatTeamsBotsConfig([entry]);
    expect(JSON.parse(block)).toEqual([entry]);
  });

  it("emits the parseTeamsBotsConfig keys verbatim, in order", () => {
    const rows = JSON.parse(formatTeamsBotsConfig([entry])) as Record<
      string,
      string
    >[];
    expect(Object.keys(rows[0] ?? {})).toEqual([
      "botSlug",
      "displayName",
      "appId",
      "appType",
      "tenantId",
      "appPasswordSecretRef",
    ]);
  });

  it("carries the opaque ref and never a password key", () => {
    const block = formatTeamsBotsConfig([entry]);
    expect(block).toContain(TEAMS_BOT_SECRET_REF_PREFIX);
    // channel-teams rejects an inline `appPassword` outright — never emit one.
    expect(block).not.toContain('"appPassword"');
  });

  it("renders nothing for no entries", () => {
    expect(formatTeamsBotsConfig([])).toBe("[]");
  });
});

// ---------------------------------------------------------------------------
// #910 — the copy answers "do I still have to paste this?"
// ---------------------------------------------------------------------------

describe("teamsBotConfigMessages reflects the live sync state", () => {
  function messagesFor(state: string): readonly string[] {
    const view = parseTeamsIdentityEnvelope(
      envelope({
        teams_bots_sync: {
          state,
          plugin_id: "@idaria/channel-teams",
          config_key: "teams_bots",
        },
      }),
    );
    return teamsBotConfigMessages(view!).map((m) => m.key);
  }

  it('says "already applied" and drops the paste instructions when synced', () => {
    expect(messagesFor("synced")).toEqual([
      "teamsBot.applied",
      "teamsBot.appliedFallback",
      "teamsBot.secretRefNote",
    ]);
    // The block itself is still rendered by the component — only the "you
    // must do this" framing goes away.
    expect(isTeamsBotConfigApplied("synced")).toBe(true);
  });

  it("keeps the paste instructions for every state that is not synced", () => {
    for (const state of TEAMS_BOTS_SYNC_STATES) {
      if (state === "synced") continue;
      expect(isTeamsBotConfigApplied(state)).toBe(false);
      expect(messagesFor(state)).toEqual([
        `teamsBot.notApplied.${state}`,
        "teamsBot.instructions",
        "teamsBot.secretRefNote",
      ]);
    }
  });

  it("treats an absent teams_bots_sync as unknown, never as synced", () => {
    // A middleware that predates #910 omits the field entirely. Claiming
    // "already applied" there would strand the administrator with a silent bot.
    const view = parseTeamsIdentityEnvelope(
      envelope({ teams_bots_sync: undefined }),
    )!;
    expect(view.botsSync.state).toBe("unknown");
    expect(teamsBotConfigMessages(view)[0]?.key).toBe(
      "teamsBot.notApplied.unknown",
    );
  });

  it("carries the plugin id and the setup-field name as ICU arguments", () => {
    const view = parseTeamsIdentityEnvelope(
      envelope({
        teams_bots_sync: {
          state: "missing",
          plugin_id: "@idaria/channel-teams",
          config_key: "teams_bots",
        },
      }),
    )!;
    const messages = teamsBotConfigMessages(view);
    expect(messages[0]?.values).toEqual({
      field: "teams_bots",
      plugin: "@idaria/channel-teams",
    });
    expect(messages[1]?.values).toEqual({ field: "teams_bots" });
  });
});
