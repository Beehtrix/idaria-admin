/**
 * ADR 0438 / ADR 0443 — what the run view says about a run's discretion labels,
 * a refused flow and content the retention removed. Read tolerantly: an older
 * kernel sends none of these fields.
 */

const DAY_MS = 86_400_000;

/** A label of the run's set, by its id (`context:…`, `source:…`, …). */
export type RunLabel = { id: string; kind: string };

/** The ids of the run's label set; null when the run has no label record. */
export function readRunLabels(run: unknown): RunLabel[] | null {
  if (typeof run !== "object" || run === null) return null;
  const set = (run as { discretionLabels?: unknown }).discretionLabels;
  if (typeof set !== "object" || set === null) return null;
  const labels = (set as { labels?: unknown }).labels;
  if (!Array.isArray(labels)) return null;
  return labels.flatMap((label: unknown) => {
    if (typeof label !== "object" || label === null) return [];
    const l = label as Record<string, unknown>;
    const id = labelId(l);
    return id ? [{ id, kind: String(l["kind"]) }] : [];
  });
}

function labelId(label: Record<string, unknown>): string | null {
  switch (label["kind"]) {
    case "context":
      return typeof label["key"] === "string"
        ? `context:${label["key"]}`
        : null;
    case "source":
      return typeof label["system"] === "string"
        ? `source:${label["system"]}`
        : null;
    case "classification":
      return typeof label["class"] === "string"
        ? `classification:${label["class"]}`
        : null;
    case "access_scope":
      return typeof label["plugin"] === "string" &&
        typeof label["scope"] === "string"
        ? `access_scope:${label["plugin"]}:${label["scope"]}`
        : null;
    default:
      return null;
  }
}

/** One violation of a refused flow: the label id and why it may not go. */
export type RefusalReason = { label: string; reason: string };

export type DiscretionRefusal = {
  egress: string | null;
  target: string | null;
  reasons: RefusalReason[];
};

/**
 * The detail of a `discretion_refused` step: the egress, its target and the
 * violations (`<label id>:<reason>`, never content).
 */
export function readDiscretionRefusal(
  code: string | null | undefined,
  detail: unknown,
): DiscretionRefusal | null {
  if (code !== "discretion_refused") return null;
  const d =
    typeof detail === "object" && detail !== null
      ? (detail as Record<string, unknown>)
      : {};
  const violations = Array.isArray(d["violations"]) ? d["violations"] : [];
  const refusal: DiscretionRefusal = {
    egress: typeof d["egress"] === "string" ? d["egress"] : null,
    target: typeof d["target"] === "string" ? d["target"] : null,
    reasons: violations.flatMap((entry: unknown) => {
      if (typeof entry !== "string") return [];
      const cut = entry.lastIndexOf(":");
      return cut > 0
        ? [{ label: entry.slice(0, cut), reason: entry.slice(cut + 1) }]
        : [{ label: entry, reason: "" }];
    }),
  };
  // Nothing to show: the caller keeps the stored message instead.
  return refusal.target || refusal.reasons.length > 0 ? refusal : null;
}

export type ContentRemoval = { removedAt: string; days: number | null };

/**
 * When the retention removed the ended run's content, and how many whole days
 * after its end. Null while the content is still there.
 */
export function readContentRemoval(run: unknown): ContentRemoval | null {
  if (typeof run !== "object" || run === null) return null;
  const r = run as { contentRemovedAt?: unknown; endedAt?: unknown };
  if (typeof r.contentRemovedAt !== "string" || !r.contentRemovedAt) {
    return null;
  }
  const removed = Date.parse(r.contentRemovedAt);
  const ended = typeof r.endedAt === "string" ? Date.parse(r.endedAt) : NaN;
  const days =
    Number.isFinite(removed) && Number.isFinite(ended) && removed >= ended
      ? Math.floor((removed - ended) / DAY_MS)
      : null;
  return { removedAt: r.contentRemovedAt, days };
}
