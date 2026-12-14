import { ApiError } from "@/lib/core/api";
import {
  parsePluginBlueprint,
  type PluginBlueprint,
} from "@/lib/core/blueprints";

import {
  KEPT_DATA_CODE,
  KEPT_DATA_UNREADABLE_CODE,
  type KeptDataSummary,
  parseKeptDataSummary,
} from "./install-kept-data";
import { parseErrorBody } from "./plugins-api";

/** What the kernel asks the administrator to confirm before it creates an install job. */
export type InstallRefusal =
  | { kind: "blueprint"; blueprint: PluginBlueprint }
  | { kind: "system_function" }
  /** ADR 0441: an earlier installation left data the new one would see;
   *  `summary` is `null` when the kernel's summary was unreadable. */
  | { kind: "kept_data"; summary: KeptDataSummary | null };

/** The confirmations an install job is retried with. */
export type InstallConfirmations = {
  confirmBlueprint?: boolean;
  adoptKeptData?: boolean;
};

/**
 * The confirmations after the administrator confirmed `refusal`, keeping the ones
 * already given: the kernel asks one at a time, so an blueprint confirmed
 * before a `kept_data` refusal must ride along on the next retry.
 */
export function confirmInstallRefusal(
  refusal: InstallRefusal,
  given: InstallConfirmations = {},
): InstallConfirmations {
  return refusal.kind === "kept_data"
    ? { ...given, adoptKeptData: true }
    : { ...given, confirmBlueprint: true };
}

/** Why an update of an installed plugin needs a confirmation (#2088). */
export const UPDATE_REASONS = [
  "becomes_blueprint",
  "descriptor_changed",
  "moves_database",
  "adds_kernel_capabilities",
  "becomes_system_function",
  /** ADR-0416: newly resolves directory people by mail. */
  "adds_directory",
  /** ADR-0420: newly asks to write to people directly, or on a new channel. */
  "adds_direct_messages",
  /** ADR-0415/0433: newly reads uploads, reads more of them, or no longer
   *  requires the agent's model to keep away from them. */
  "adds_turn_uploads",
  /** ADR-0423: a capability stops being workflow-only. */
  "removes_conductor_only",
] as const;

export type UpdateReason = (typeof UPDATE_REASONS)[number];

/**
 * Has the administrator already given what `refusal` asks for? A refusal repeated
 * after its own confirmation is an error, not a second question.
 */
export function isRefusalConfirmed(
  refusal: InstallRefusal,
  given: InstallConfirmations,
): boolean {
  return refusal.kind === "kept_data"
    ? given.adoptKeptData === true
    : given.confirmBlueprint === true;
}

/**
 * The refusal to ask about after `error`, `null` when the error is final:
 * not a confirmation, or one the administrator already gave.
 */
export function pendingRefusal(
  error: unknown,
  given: InstallConfirmations,
): InstallRefusal | null {
  const refusal = installRefusal(error);
  return refusal && !isRefusalConfirmed(refusal, given) ? refusal : null;
}

/**
 * ADR 0441: configure runs the kept-data check again. A 409
 * `install.kept_data` there means the kernel cancelled the job; ask, then
 * create a new one with the adoption. Other refusals do not occur there.
 */
export function configureRefusal(
  error: unknown,
  given: InstallConfirmations,
): InstallRefusal | null {
  const refusal = pendingRefusal(error, given);
  return refusal?.kind === "kept_data" ? refusal : null;
}

/** ADR 0441: the kept-data check failed; the same request may be retried. */
export function isKeptDataUnreadable(error: unknown): boolean {
  return error instanceof ApiError && error.code === KEPT_DATA_UNREADABLE_CODE;
}

/**
 * The confirmation a refused install job asks for, `null` for every other
 * error. An blueprint refusal without a readable descriptor is not
 * confirmable: the administrator could not see what is being confirmed. A
 * `kept_data` refusal stays confirmable without a readable summary, which is
 * only informational.
 */
export function installRefusal(error: unknown): InstallRefusal | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = parseErrorBody(error);
  if (body?.code === KEPT_DATA_CODE) {
    const details = body.details as { kept_data?: unknown } | undefined;
    return {
      kind: "kept_data",
      summary: parseKeptDataSummary(details?.kept_data),
    };
  }
  if (body?.code === "install.system_function_confirmation_required") {
    return { kind: "system_function" };
  }
  if (body?.code !== "install.blueprint_confirmation_required") return null;
  const blueprint = parsePluginBlueprint(
    (body.details as { blueprint?: unknown } | undefined)?.blueprint,
  );
  return blueprint ? { kind: "blueprint", blueprint } : null;
}

/**
 * The reasons of a refused update or upload that asks for confirmation;
 * `null` when the error is another one. A reason this build does not know is
 * dropped, an empty list still asks (the confirmation is required either way).
 */
export function updateRefusalReasons(error: unknown): UpdateReason[] | null {
  const refusal = updateRefusal(error);
  if (!refusal) return null;
  const raw = refusal.details?.reasons;
  if (!Array.isArray(raw)) return [];
  return raw.filter((reason): reason is UpdateReason =>
    (UPDATE_REASONS as readonly unknown[]).includes(reason),
  );
}

/** The non-empty strings of a details list; anything else is dropped. */
function stringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is string => typeof entry === "string" && entry !== "",
  );
}

/**
 * ADR-0407: the kernel capabilities a refused update newly asks to run
 * without an agent. Confirming the update grants none of them.
 */
export function updateRefusalKernelCapabilities(error: unknown): string[] {
  return stringList(updateRefusal(error)?.details?.kernel_capabilities);
}

/** ADR-0415 — the upload declaration of the new version, as the kernel names it. */
export type TurnUploadsDeclaration = {
  mediaTypes: string[];
  maxBytes: number;
  /** ADR-0433 — reads only for agents whose model does not read files. */
  requiresIngestOff: boolean;
};

function turnUploadsDeclaration(raw: unknown): TurnUploadsDeclaration | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as {
    media_types?: unknown;
    max_bytes?: unknown;
    requires_upload_ingest_off?: unknown;
  };
  if (typeof value.max_bytes !== "number") return null;
  return {
    mediaTypes: stringList(value.media_types),
    maxBytes: value.max_bytes,
    requiresIngestOff: value.requires_upload_ingest_off === true,
  };
}

/** What a refused update names beside its reasons. */
export type UpdateRefusalExtras = {
  /** ADR-0407: kernel capabilities newly requested. */
  kernelCapabilities: string[];
  /** ADR-0416: what the new version resolves in the directory (`email`). */
  directoryResolve: string[];
  /** ADR-0420: channel types newly declared for direct messages. */
  directMessageChannels: string[];
  /** ADR-0415: the new version's upload declaration. */
  turnUploads: TurnUploadsDeclaration | null;
  /** ADR-0423: capabilities that stop being workflow-only. */
  conductorOnlyRemoved: string[];
  /** ADR-0423: slugs of the agents that would gain them as tools; `null`
   *  when the kernel did not name them. */
  agentsGainingTools: string[] | null;
};

export const NO_UPDATE_EXTRAS: UpdateRefusalExtras = {
  kernelCapabilities: [],
  directoryResolve: [],
  directMessageChannels: [],
  turnUploads: null,
  conductorOnlyRemoved: [],
  agentsGainingTools: null,
};

export function updateRefusalExtras(error: unknown): UpdateRefusalExtras {
  const details = updateRefusal(error)?.details;
  return {
    kernelCapabilities: stringList(details?.kernel_capabilities),
    directoryResolve: stringList(details?.directory_resolve),
    directMessageChannels: stringList(details?.direct_message_channels),
    turnUploads: turnUploadsDeclaration(details?.turn_uploads),
    conductorOnlyRemoved: stringList(details?.conductor_only_removed),
    agentsGainingTools: Array.isArray(details?.agents_gaining_tools)
      ? stringList(details.agents_gaining_tools)
      : null,
  };
}

type UpdateRefusalDetails =
  | {
      reasons?: unknown;
      kernel_capabilities?: unknown;
      directory_resolve?: unknown;
      direct_message_channels?: unknown;
      turn_uploads?: unknown;
      conductor_only_removed?: unknown;
      agents_gaining_tools?: unknown;
    }
  | null
  | undefined;

/** `null` when the error is not an update confirmation refusal. */
function updateRefusal(
  error: unknown,
): { details: UpdateRefusalDetails } | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = parseErrorBody(error);
  if (body?.code !== "package.blueprint_confirmation_required") return null;
  return { details: body.details as UpdateRefusalDetails };
}
