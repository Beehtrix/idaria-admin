import type { Point } from "./canvas-model";

const STORAGE_KEY = "idaria.agent-canvas.positions.v1";

function isPoint(value: unknown): value is Point {
  if (typeof value !== "object" || value === null) return false;
  const point = value as Record<string, unknown>;
  return Number.isFinite(point["x"]) && Number.isFinite(point["y"]);
}

/** Where the administrator moved nodes to, per browser. Unreadable = nothing moved. */
export function readStoredPositions(): Map<string, Point> {
  if (typeof window === "undefined") return new Map();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (typeof parsed !== "object" || parsed === null) return new Map();
    return new Map(
      Object.entries(parsed).filter((entry): entry is [string, Point] =>
        isPoint(entry[1]),
      ),
    );
  } catch {
    return new Map();
  }
}

/** A full or blocked storage only costs the arrangement, never the canvas. */
export function writeStoredPositions(positions: ReadonlyMap<string, Point>) {
  try {
    if (positions.size === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(Object.fromEntries(positions)),
    );
  } catch {
    // Storage is optional: the default arrangement applies on the next visit.
  }
}
