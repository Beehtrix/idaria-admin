import { callJson, revisionField } from "@/lib/core/agents";

/**
 * ADR-0433 — does the agent's model read the files people send it? `off`
 * leaves a placeholder in the turn; plugins still read the files through
 * `turnUploads@1`.
 */
export type UploadIngest = "on" | "off";

export interface AgentUploadIngestDto {
  slug: string;
  upload_ingest: UploadIngest;
  /** ADR-0277 — sent back as `expected_revision` on the next save. */
  revision?: number;
}

/** As a turn reads it: anything but an explicit `on` is off. */
export function parseUploadIngest(raw: unknown): UploadIngest {
  return raw === "on" ? "on" : "off";
}

function path(slug: string): string {
  return `/v1/admin/agents/${encodeURIComponent(slug)}/upload-ingest`;
}

export async function getAgentUploadIngest(
  slug: string,
): Promise<AgentUploadIngestDto> {
  const res = await callJson<Partial<AgentUploadIngestDto>>(path(slug));
  return {
    slug: typeof res.slug === "string" ? res.slug : slug,
    upload_ingest: parseUploadIngest(res.upload_ingest),
    ...(typeof res.revision === "number" ? { revision: res.revision } : {}),
  };
}

export async function setAgentUploadIngest(
  slug: string,
  value: UploadIngest,
  expectedRevision?: number,
): Promise<{ ok: boolean; upload_ingest: UploadIngest; revision?: number }> {
  return callJson(path(slug), {
    method: "PUT",
    body: JSON.stringify({
      upload_ingest: value,
      ...revisionField(expectedRevision),
    }),
  });
}
