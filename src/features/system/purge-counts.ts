import type {
  MemoryPurgePreviewResult,
  MemoryPurgeResult,
} from "@/lib/core/api";

import type { PurgePluginData } from "./purge-plugin-data";

/**
 * Counts newer kernels add to the purge preview. Each is absent on a kernel
 * that does not know the layer, which is not the same as zero.
 *
 * - `workflowPositionCount`, `workflowMessageCount`: ADR 0417, positions of
 *   typed workflow results that name the person and the messages to them.
 * - `directSendCount`: ADR 0420, rows of the administrator direct-send log.
 * - `pluginData`: ADR 0426, the plugin layer of a `user` purge.
 */
export type PurgePreview = MemoryPurgePreviewResult & {
  workflowPositionCount?: number;
  workflowMessageCount?: number;
  directSendCount?: number;
  pluginData?: PurgePluginData;
};

export type PurgeReport = MemoryPurgeResult & {
  workflowPositionsCleared?: number;
  workflowMessagesCleared?: number;
  directSendsDeleted?: number;
  pluginData?: PurgePluginData;
};

/** The person-related layers, in display order. */
export const PERSON_LAYERS = [
  "datasets",
  "processes",
  "identity",
  "sessions",
  "generated_files",
  "workflow_positions",
  "workflow_messages",
  "direct_sends",
] as const;

export type PersonLayer = (typeof PERSON_LAYERS)[number];

export type LayerCount = { layer: PersonLayer; count: number };

function present(
  entries: readonly [PersonLayer, number | undefined][],
): LayerCount[] {
  return entries.flatMap(([layer, count]) =>
    typeof count === "number" ? [{ layer, count }] : [],
  );
}

/** What the preview says it would remove beyond memory and history. */
export function previewLayers(preview: PurgePreview): LayerCount[] {
  return present([
    ["datasets", preview.datasetCount],
    ["processes", preview.processCount],
    ["identity", preview.identityCount],
    ["sessions", preview.sessionAccountCount],
    ["generated_files", preview.generatedFileCount],
    ["workflow_positions", preview.workflowPositionCount],
    ["workflow_messages", preview.workflowMessageCount],
    ["direct_sends", preview.directSendCount],
  ]);
}

/** What the purge reports it removed beyond memory and history. */
export function reportLayers(report: PurgeReport): LayerCount[] {
  return present([
    ["datasets", report.datasetsDeleted],
    ["processes", report.processesDeleted],
    ["identity", report.identityDeleted],
    ["sessions", report.sessionsRevoked],
    ["generated_files", report.generatedFilesDeleted],
    ["workflow_positions", report.workflowPositionsCleared],
    ["workflow_messages", report.workflowMessagesCleared],
    ["direct_sends", report.directSendsDeleted],
  ]);
}

/**
 * `true` when the preview found nothing at all. Every layer counts: a person
 * who only appears in workflow results or the send log still has something
 * the purge removes.
 */
export function isEmptyPreview(preview: PurgePreview): boolean {
  const layered = previewLayers(preview).reduce(
    (sum, entry) => sum + entry.count,
    0,
  );
  return (
    preview.scratchCount +
      preview.kgCount +
      preview.chatHistoryCount +
      (preview.kgDeownedCount ?? 0) +
      layered ===
      0 && preview.reseedEntries.length === 0
  );
}

/** Kernel layer names in `user_layers_unsupported` that the UI can name:
 *  every person layer, by the kernel's name for it. */
const UNSUPPORTED_LAYER: Record<string, PersonLayer> = Object.fromEntries(
  PERSON_LAYERS.map((layer) => [layer, layer]),
);

/**
 * The `layers` parameter of `user_layers_unsupported` (`"processes,
 * direct_sends"`), split into layers the UI names and the rest, which it
 * shows as they came.
 */
export function unsupportedLayers(param: string | undefined): {
  known: PersonLayer[];
  unknown: string[];
} {
  const names = (param ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return {
    known: names.flatMap((name) =>
      Object.hasOwn(UNSUPPORTED_LAYER, name) ? [UNSUPPORTED_LAYER[name]!] : [],
    ),
    unknown: names.filter((name) => !Object.hasOwn(UNSUPPORTED_LAYER, name)),
  };
}
