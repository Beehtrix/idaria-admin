import type { useFormatter, useTranslations } from "next-intl";

import {
  AUTO_CLASSIFIER_ACTOR,
  type FieldClassificationAction,
  type FieldClassificationItem,
  type FieldClassificationStatus,
} from "@/lib/core/api";

import type { FieldItem, FieldReason } from "./api";

export type Translate = ReturnType<typeof useTranslations>;
export type Formatter = ReturnType<typeof useFormatter>;

/** The tool an uploaded dataset is read through; its scope is the dataset id. */
export const DATASET_TOOL = "query_dataset";
/** The scope of a source whose results name no model. */
export const NO_SCOPE = "-";

/** Order of the status list, as on the board. */
export const STATUS_ORDER: readonly FieldClassificationStatus[] = [
  "needs_clarification",
  "suggested",
  "confirmed_conflict",
  "auto_revoked",
  "auto_approved",
  "confirmed",
  "personal",
  "kept_masked",
  "rejected",
];

export const STATUS_TONE: Partial<
  Record<FieldClassificationStatus, "ok" | "warn">
> = {
  needs_clarification: "warn",
  confirmed_conflict: "warn",
  auto_revoked: "warn",
  auto_approved: "ok",
  confirmed: "ok",
  personal: "warn",
  kept_masked: "warn",
  rejected: "warn",
};

const ACTIONS_BY_STATUS: Record<
  FieldClassificationStatus,
  readonly FieldClassificationAction[]
> = {
  suggested: ["confirm", "keep_masked"],
  needs_clarification: ["confirm", "keep_masked"],
  auto_revoked: ["confirm", "keep_masked"],
  personal: ["keep_masked"],
  auto_approved: ["revert", "confirm"],
  confirmed: ["revert"],
  confirmed_conflict: ["confirm", "revert"],
  rejected: ["revert"],
  kept_masked: ["revert"],
};

export function actionsFor(
  status: FieldClassificationStatus,
): readonly FieldClassificationAction[] {
  return ACTIONS_BY_STATUS[status] ?? [];
}

export function actionLabelKey(
  status: FieldClassificationStatus,
  action: FieldClassificationAction,
): string {
  if (action === "confirm" && status === "confirmed_conflict") {
    return "button.confirm_again";
  }
  if (action === "confirm" && status === "auto_approved") {
    return "button.take_ownership";
  }
  return `button.${action}`;
}

const SIMPLE_REASONS = new Set([
  "unknown_model",
  "name_hit",
  "name_near_miss",
  "name_detector_unavailable",
  "not_seen_yet",
  "no_relation_info",
  "no_scope",
  "changed_since_decision",
  "confirmed_conflict",
  "auto_revoked",
  "admin_override",
]);

/** Reasons that explain the classifier's rating; the declaration has its
 *  own line and the revocation its own status. */
const NOT_A_RATING = new Set(["plugin_declared", "auto_revoked"]);

/**
 * The admin may release the field only with an explicit override (ADR 0430):
 * the kernel says so per item (`overridable`), or answered a confirm on it
 * with 409 `overridable: true` (`offered`). An older kernel says neither.
 */
export function canOverride(item: FieldItem, offered = false): boolean {
  return item.overridable === true || offered;
}

/** The reasons the override dialog names. */
export function ratingReasons(item: FieldClassificationItem): FieldReason[] {
  return item.reasons.filter((reason) => !NOT_A_RATING.has(reason.code));
}

/** The row's regular actions. A plain confirm is refused where only the
 *  override releases; the override takes its place there. */
export function rowActions(
  item: FieldItem,
  offered = false,
): readonly FieldClassificationAction[] {
  const actions = actionsFor(item.status);
  return canOverride(item, offered)
    ? actions.filter((action) => action !== "confirm")
    : actions;
}

/** Statuses whose field the setting already covers (released). */
const COVERED_STATUSES: ReadonlySet<FieldClassificationStatus> = new Set([
  "confirmed",
  "confirmed_conflict",
  "auto_approved",
]);

export function isCovered(status: FieldClassificationStatus): boolean {
  return COVERED_STATUSES.has(status);
}

function percent(
  value: number | undefined,
  t: Translate,
  format: Formatter,
): string {
  return typeof value === "number" && Number.isFinite(value)
    ? format.number(value, { style: "percent", maximumFractionDigits: 0 })
    : t("field.none");
}

export function modelList(
  models: readonly string[] | undefined,
  t: Translate,
  format: Formatter,
): string {
  const clean = (models ?? []).filter((model) => model.length > 0);
  return clean.length > 0
    ? format.list(clean, { type: "conjunction" })
    : t("field.none");
}

export function scopeText(
  source: { readonly toolName: string; readonly scope: string },
  t: Translate,
): string {
  if (source.scope === NO_SCOPE) return t("scope.none");
  if (source.toolName === DATASET_TOOL) {
    return t("scope.dataset", { id: source.scope });
  }
  return t("scope.model", { model: source.scope });
}

export function formatDay(
  iso: string | null | undefined,
  format: Formatter,
): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return format.dateTime(date, { day: "2-digit", month: "2-digit" });
}

export function reasonText(
  reason: FieldReason,
  t: Translate,
  format: Formatter,
): string {
  const models = modelList(reason.models, t, format);
  switch (reason.code) {
    case "person_model":
    case "conflicting_targets":
      return t(`reason.${reason.code}`, { models });
    case "known_non_personal":
    case "haiku_personal":
    case "haiku_uncertain":
      return t(`reason.${reason.code}`);
    case "haiku_non_personal":
      return t("reason.haiku_non_personal", {
        confidence: percent(reason.confidence, t, format),
      });
    case "plugin_declared":
    case "declaration_withdrawn":
      return t(`reason.${reason.code}`, { plugin: reason.pluginId ?? "" });
    case "legacy_entry":
      return t("reason.legacy_entry", { entry: reason.entry ?? "" });
    case "identity_hit":
      return t("reason.identity_hit", {
        types: modelList(reason.hitTypes, t, format),
      });
    case "sample_clean":
      return t("reason.sample_clean", { count: reason.sampleCount ?? 0 });
    case "auto_approved":
      if (reason.basis === "haiku") {
        return t("reason.auto_approved_haiku", {
          confidence: percent(reason.confidence, t, format),
        });
      }
      return reason.basis === "known_non_personal"
        ? t("reason.auto_approved_known")
        : t("reason.auto_approved");
    default:
      return SIMPLE_REASONS.has(reason.code)
        ? t(`reason.${reason.code}`)
        : t("reason.unknown", { code: reason.code });
  }
}

export function decisionText(
  item: FieldClassificationItem,
  t: Translate,
  format: Formatter,
): string | null {
  const decision = item.decision;
  if (!decision) return null;
  const when = formatDay(decision.at, format);
  if (when === null) return null;
  const by =
    decision.by === AUTO_CLASSIFIER_ACTOR
      ? t("decision.system_actor")
      : (decision.by ?? t("decision.unknown_actor"));
  return t(`decision.${decision.action}`, { by, when });
}

export type FieldGroup = {
  key: string;
  toolName: string;
  scope: string;
  items: FieldClassificationItem[];
};

/** Tool plus scope in code point order, uploaded datasets last. */
export function groupFields(
  items: readonly FieldClassificationItem[],
): FieldGroup[] {
  const groups = new Map<string, FieldGroup>();
  for (const item of items) {
    const key = `${item.toolName} ${item.scope}`;
    const group = groups.get(key);
    if (group) group.items.push(item);
    else {
      groups.set(key, {
        key,
        toolName: item.toolName,
        scope: item.scope,
        items: [item],
      });
    }
  }
  const rank = (group: FieldGroup) =>
    `${group.toolName === DATASET_TOOL ? 1 : 0} ${group.key}`;
  return [...groups.values()].sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
}

/** Skips of a bulk action, counted per reason code. */
export function skipReasonCounts(
  skipped: readonly { reason: string }[],
): { code: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const skip of skipped) {
    counts.set(skip.reason, (counts.get(skip.reason) ?? 0) + 1);
  }
  return [...counts.entries()].map(([code, count]) => ({ code, count }));
}
