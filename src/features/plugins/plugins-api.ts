import { ApiError } from "@/lib/core/api";

const BASE = "/bot-api/v1";

export type ErrorBody = {
  code?: string;
  message?: string;
  details?: unknown;
  params?: Record<string, unknown>;
  field?: string;
  hint?: string;
};

export function parseErrorBody(error: unknown): ErrorBody | null {
  if (!(error instanceof ApiError) || !error.body) return null;
  try {
    const parsed: unknown = JSON.parse(error.body);
    return typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed)
      ? (parsed as ErrorBody)
      : null;
  } catch {
    return null;
  }
}

/** String values of `params`, the only ones a catalog text can interpolate. */
export function stringParams(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

export async function acknowledgePluginVerdict(id: string): Promise<void> {
  const response = await fetch(
    `${BASE}/store/plugins/${encodeURIComponent(id)}/verdict/acknowledgement`,
    {
      method: "POST",
      headers: { accept: "application/json" },
      credentials: "include",
    },
  );
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new ApiError(
      response.status,
      `POST verdict/acknowledgement failed: ${String(response.status)}`,
      body,
    );
  }
}

export type ConnectionVerdict =
  "connected" | "rejected" | "inconclusive" | "no_probe";

export type ConnectionResult = {
  verdict: ConnectionVerdict;
  detail: string | null;
};

/** Anything but a clear answer is „could not be checked“, never „works“. */
export async function verifyPluginConnection(
  id: string,
): Promise<ConnectionResult> {
  const inconclusive: ConnectionResult = {
    verdict: "inconclusive",
    detail: null,
  };
  const response = await fetch(
    `${BASE}/admin/runtime/installed/${encodeURIComponent(id)}/verify`,
    {
      method: "POST",
      headers: { accept: "application/json" },
      credentials: "include",
    },
  )
    .then((value) => value)
    .catch(() => null);
  if (!response?.ok) return inconclusive;
  const body = await response
    .json()
    .then((value) => value as Record<string, unknown>)
    .catch(() => null);
  if (!body) return inconclusive;
  const detail = typeof body["detail"] === "string" ? body["detail"] : null;
  if (body["status"] === "connected") return { verdict: "connected", detail };
  if (body["status"] === "rejected") return { verdict: "rejected", detail };
  return {
    verdict: body["reason"] === "no_probe" ? "no_probe" : "inconclusive",
    detail,
  };
}

/** Top-level navigation, the middleware answers with a 302 to the provider. */
export function oauthStartUrl(pluginId: string, fieldKey: string): string {
  const params = new URLSearchParams({ pluginId, fieldKey });
  return `${BASE}/install/oauth/start?${params.toString()}`;
}

/** The proxy adds `/api` again, so the manifest prefix has to go. */
export function adminUiSrc(path: string): string {
  return `/bot-api${path.replace(/^\/api(?=\/|$)/, "")}`;
}

export function pluginHref(id: string): string {
  return `/capabilities/plugins/${encodeURIComponent(id)}`;
}
