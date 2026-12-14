import { cache } from "react";

import { RSC_FETCH_TIMEOUT_MS } from "@/lib/core/api";

/**
 * Whether an answer says the thing is gone: only a 404 whose body names one
 * of `codes`. A bare 404 ("Cannot GET", an older kernel without the route),
 * a 401, a 5xx or a timeout say nothing about the thing; the page then
 * renders and its client side decides, so an outage never looks like a 404.
 */
export function isMissingVerdict(
  status: number,
  body: unknown,
  codes: readonly string[],
): boolean {
  if (status !== 404 || body === null || typeof body !== "object") {
    return false;
  }
  const record = body as Record<string, unknown>;
  return [record["code"], record["error"]].some(
    (value) => typeof value === "string" && codes.includes(value),
  );
}

/**
 * Asks the middleware server-side, with the browser's session cookies, so a
 * detail page can call `notFound()` before anything is streamed and the
 * response carries 404 (core ADR 0160). Server components only.
 */
export const middlewareReportsMissing = cache(
  async (path: string, codes: readonly string[]): Promise<boolean> => {
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    const cookie = jar
      .getAll()
      .map((entry) => `${entry.name}=${entry.value}`)
      .join("; ");
    const base = process.env["MIDDLEWARE_URL"] || "http://localhost:3979";
    return fetch(`${base}/api${path}`, {
      headers: cookie ? { cookie } : {},
      cache: "no-store",
      signal: AbortSignal.timeout(RSC_FETCH_TIMEOUT_MS),
    })
      .then(async (res) =>
        isMissingVerdict(
          res.status,
          res.status === 404 ? await res.json().catch(() => null) : null,
          codes,
        ),
      )
      .catch(() => false);
  },
);

/** A plugin the store does not know (or hides): `store.plugin_not_found`. */
export function storePluginMissing(pluginId: string): Promise<boolean> {
  return middlewareReportsMissing(
    `/v1/store/plugins/${encodeURIComponent(pluginId)}`,
    ["store.plugin_not_found"],
  );
}
