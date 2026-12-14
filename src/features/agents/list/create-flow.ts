import {
  AGENT_CREATE_STEPS,
  type AgentCreateResult,
  type AgentCreateStep,
} from "@/lib/core/agent-create-flow";
import { ApiError } from "@/lib/core/api";

export type CreateFailure = Extract<AgentCreateResult, { ok: false }>;

export type OutcomeStep = {
  step: AgentCreateStep;
  state: "done" | "failed" | "pending";
};

/** Every step of the flow and how far it got. Steps it skipped stay pending. */
export function outcomeSteps(result: CreateFailure): OutcomeStep[] {
  return AGENT_CREATE_STEPS.map((step) => ({
    step,
    state: result.done.includes(step)
      ? "done"
      : step === result.failedStep
        ? "failed"
        : "pending",
  }));
}

/** The store's answer to a slug that is taken, under any of its codes. */
export function isSlugTaken(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  if (
    error.code === "agent_slug_taken" ||
    error.code === "slug_taken" ||
    error.code === "duplicate_slug"
  ) {
    return true;
  }
  return (
    error.code === "config_validation" &&
    (error.serverMessage ?? "").includes("already exists")
  );
}

/** The plugin id of a 409 `blueprint_plugin_not_running`, or `null`. */
export function blueprintPluginNotRunning(error: unknown): string | null {
  if (
    !(error instanceof ApiError) ||
    error.code !== "blueprint_plugin_not_running"
  ) {
    return null;
  }
  try {
    const body = JSON.parse(error.body) as { plugin_id?: unknown };
    return typeof body.plugin_id === "string" ? body.plugin_id : null;
  } catch {
    return null;
  }
}

/** The primary subtag of a language tag (`de-CH` → `de`), lower case. */
function primaryLanguage(tag: string | null | undefined): string | null {
  const primary = tag?.trim().toLowerCase().split(/[-_]/)[0];
  return primary ? primary : null;
}

/** Whether a template is written in another language than the UI. */
export function isForeignTemplate(
  template: { language: string | null },
  locale: string,
): boolean {
  const language = primaryLanguage(template.language);
  return language !== null && language !== primaryLanguage(locale);
}

/**
 * Plugins ship a template once per language (`knowledge-companion`,
 * `knowledge-companion-de`). Show the UI's language; a plugin without a
 * template in it keeps its others (marked by the caller), and a template
 * without a language is always shown.
 */
export function templatesForLocale<
  T extends { plugin_id: string; language: string | null },
>(templates: readonly T[], locale: string): T[] {
  const covered = new Set(
    templates
      .filter((template) => !isForeignTemplate(template, locale))
      .filter((template) => primaryLanguage(template.language) !== null)
      .map((template) => template.plugin_id),
  );
  return templates.filter(
    (template) =>
      !isForeignTemplate(template, locale) || !covered.has(template.plugin_id),
  );
}
