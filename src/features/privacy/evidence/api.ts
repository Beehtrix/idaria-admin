import { ApiError } from "@/lib/core/api";
import { provenanceExportUrl } from "@/lib/core/provenance";
import type { ReceiptsPageDto } from "@/lib/core/receipts";

export const PAGE_SIZE = 25;

export type ReceiptQuery = {
  scope?: string;
  from?: string;
  cursor?: string;
  limit?: number;
};

/** `listReceipts` plus the `from` filter the core client does not send. */
export async function listReceiptsPage(
  query: ReceiptQuery,
): Promise<ReceiptsPageDto> {
  const params = new URLSearchParams({
    limit: String(query.limit ?? PAGE_SIZE),
  });
  if (query.scope) params.set("scope", query.scope);
  if (query.from) params.set("from", query.from);
  if (query.cursor) params.set("cursor", query.cursor);
  const res = await fetch(`/bot-api/v1/admin/receipts?${params}`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new ApiError(res.status, `receipts list: ${res.status}`, body);
  }
  return (await res.json()) as ReceiptsPageDto;
}

function fileNameOf(header: string | null): string {
  const match = header?.match(/filename="?([^";]+)"?/);
  return (
    match?.[1] ??
    `idaria-audit-export-${new Date().toISOString().slice(0, 10)}.jsonl`
  );
}

/** Fetches first, so a failed export is shown instead of a broken download. */
export async function downloadSignedExport(): Promise<void> {
  const res = await fetch(provenanceExportUrl(), {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new ApiError(res.status, `provenance export: ${res.status}`, body);
  }
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileNameOf(res.headers.get("content-disposition"));
  link.click();
  URL.revokeObjectURL(url);
}
