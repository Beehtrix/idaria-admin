import type { AdminAgentDto } from "@/lib/core/agents";
import {
  type BlueprintSettings,
  type BlueprintSettingValue,
  parseNumberListInput,
} from "@/lib/core/blueprint-settings";
import {
  moderationEnginePluginId,
  type ModerationEngineStatus,
  type ModeratorContractIssue,
} from "@/lib/core/moderators";

export type EngineLoad =
  | { phase: "loading" }
  | { phase: "failed" }
  | { phase: "loaded"; status: ModerationEngineStatus };

/**
 * The moderator's grant row for the instance's engine. The kernel attaches
 * it by itself; a missing or switched-off row is a fault to repair.
 */
export type EngineGrantState =
  "attached" | "disabled" | "missing" | "no_engine";

export function engineGrantState(
  agent: Pick<AdminAgentDto, "plugins">,
  engine: EngineLoad,
): EngineGrantState {
  if (engine.phase !== "loaded") return "no_engine";
  const pluginId = moderationEnginePluginId(engine.status);
  if (pluginId === null) return "no_engine";
  const row = agent.plugins.find((plugin) => plugin.id === pluginId);
  if (!row) return "missing";
  return row.enabled ? "attached" : "disabled";
}

export type TeamsReadiness =
  "loading" | "ready" | "missing" | "provisioning" | "failed" | "unknown";

/**
 * ADR 0023 §3 — the channels a moderator works on: Teams when its own
 * Teams identity is installed, plus every channel with an own bot.
 */
export function moderatorChannels(
  agent: Pick<AdminAgentDto, "own_bot_channels">,
  teams: TeamsReadiness,
): string[] {
  const others = (agent.own_bot_channels ?? []).filter(
    (channel) => channel !== "teams",
  );
  return [...(teams === "ready" ? ["teams"] : []), ...others];
}

/** Product names, the same in every language. */
const CHANNEL_LABELS: Readonly<Record<string, string>> = {
  teams: "Microsoft Teams",
  slack: "Slack",
  discord: "Discord",
  telegram: "Telegram",
  whatsapp: "WhatsApp",
};

export function channelLabel(channelType: string): string {
  return CHANNEL_LABELS[channelType] ?? channelType;
}

// ── blueprint settings (ADR 0023 §2) ─────────────────────────────────────

/** `""` = unset: the plugin's instance setting applies. */
export type SettingsDraft = Readonly<Record<string, string>>;

export function settingsDraftOf(settings: BlueprintSettings): SettingsDraft {
  return Object.fromEntries(
    settings.fields.map((field) => {
      const value = settings.values[field.key];
      if (value === undefined) return [field.key, ""];
      return [
        field.key,
        Array.isArray(value) ? value.join(", ") : String(value),
      ];
    }),
  );
}

export type SettingsChanges =
  | { ok: true; changes: Record<string, BlueprintSettingValue | null> }
  | { ok: false; invalid: string[] };

/** The PUT body, or the keys that do not parse (`null` clears a field). */
export function settingsChangesOf(
  settings: BlueprintSettings,
  draft: SettingsDraft,
): SettingsChanges {
  const changes: Record<string, BlueprintSettingValue | null> = {};
  const invalid: string[] = [];
  for (const field of settings.fields) {
    const raw = (draft[field.key] ?? "").trim();
    if (raw === "") {
      changes[field.key] = null;
      continue;
    }
    if (field.type === "enum") {
      changes[field.key] = raw;
      continue;
    }
    const list = parseNumberListInput(raw);
    if (!list || (field.max_items !== null && list.length > field.max_items)) {
      invalid.push(field.key);
    } else {
      changes[field.key] = list;
    }
  }
  return invalid.length > 0 ? { ok: false, invalid } : { ok: true, changes };
}

/** One line per rule and place: the kernel may report a rule twice. */
export function uniqueIssues(
  issues: readonly ModeratorContractIssue[],
): ModeratorContractIssue[] {
  return issues.filter(
    (issue, index, all) =>
      all.findIndex((o) => o.rule === issue.rule && o.path === issue.path) ===
      index,
  );
}
