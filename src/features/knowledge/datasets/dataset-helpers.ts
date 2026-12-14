import type { DatasetUploadResponse } from "@/lib/core/api";

export const LIST_PAGE = 50;
export const ROW_PAGE = 25;
export const MAX_ROWS = 50_000;
export const MAX_MB = 25;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const LINK_KEY_PREFIX = "__k_";
const ACCEPTED = /\.(csv|xlsx|xlsm)$/i;
const PREVIEW_BYTES = 64 * 1024;
const PREVIEW_ROWS = 5;

export const ACCEPT_ATTRIBUTE =
  ".csv,text/csv,.xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel.sheet.macroenabled.12";

/** The columns of the uploaded file, without generated link-key columns. */
export function fileColumns<T extends { name: string }>(
  columns: readonly T[],
): T[] {
  return columns.filter((column) => !column.name.startsWith(LINK_KEY_PREFIX));
}

export function renderCell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export function fileProblem(file: File): "type" | "size" | null {
  if (!ACCEPTED.test(file.name)) return "type";
  if (file.size > MAX_BYTES) return "size";
  return null;
}

export type SheetReceipt = {
  sheetName?: string;
  dataset: DatasetUploadResponse["dataset"];
  privacyScan: DatasetUploadResponse["privacyScan"];
  truncation: DatasetUploadResponse["truncation"];
};

/** The server reports every sheet in `datasets`; older ones only the first. */
export function sheetsOf(response: DatasetUploadResponse): SheetReceipt[] {
  const all = (response as { datasets?: SheetReceipt[] }).datasets;
  return all && all.length > 0 ? all : [response];
}

export type LocalPreview = {
  columns: string[];
  rows: string[][];
  /** The file is longer than the part read for this preview. */
  partial: boolean;
};

function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && quoted && line[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      cells.push(cell);
      cell = "";
    } else {
      cell += char;
    }
  }
  cells.push(cell);
  return cells;
}

function stripBom(line: string): string {
  return line.charCodeAt(0) === 0xfeff ? line.slice(1) : line;
}

function detectDelimiter(line: string): string {
  const candidates = [",", ";", "\t"];
  return candidates.reduce((best, candidate) =>
    line.split(candidate).length > line.split(best).length ? candidate : best,
  );
}

/**
 * Reads the head of a CSV in the browser. Nothing leaves the machine before
 * the administrator confirms the import; the server parses the file again.
 */
export async function readLocalPreview(
  file: File,
): Promise<LocalPreview | null> {
  if (!/\.csv$/i.test(file.name)) return null;
  const text = await file.slice(0, PREVIEW_BYTES).text();
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const [head, ...rest] = lines;
  if (head === undefined) return { columns: [], rows: [], partial: false };
  const delimiter = detectDelimiter(head);
  return {
    columns: splitLine(stripBom(head), delimiter),
    rows: rest.slice(0, PREVIEW_ROWS).map((line) => splitLine(line, delimiter)),
    partial: file.size > PREVIEW_BYTES,
  };
}
