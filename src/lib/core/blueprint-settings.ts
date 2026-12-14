import { ApiError } from "./api";
import type { BlueprintText } from "./blueprints";

/**
 * #2066 — per-agent settings of an agent's blueprint (spec 2043 §7): for a
 * moderator its default methods and reminder policy. The fields come from
 * the blueprint plugin's manifest; the kernel validates and stores the values
 * (`GET/PUT /v1/admin/agents/:slug/blueprint-settings`). A field that is
 * not set uses the plugin's instance setting.
 */

export type BlueprintSettingValue = string | number[];

export interface BlueprintSettingField {
  readonly key: string;
  readonly type: "enum" | "number_list";
  readonly label: BlueprintText;
  readonly help: BlueprintText | null;
  readonly options:
    readonly { readonly value: string; readonly label: BlueprintText }[] | null;
  readonly max_items: number | null;
}

export interface BlueprintSettings {
  readonly blueprint: string;
  readonly fields: readonly BlueprintSettingField[];
  readonly values: Readonly<Record<string, BlueprintSettingValue>>;
}

export interface BlueprintSettingIssue {
  readonly key: string;
  readonly message: string;
}

function botApi(path: string): string {
  return typeof window !== "undefined"
    ? `/bot-api${path}`
    : `${process.env["MIDDLEWARE_URL"] ?? "http://localhost:3979"}/api${path}`;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(botApi(path), {
    ...init,
    headers: { accept: "application/json", "content-type": "application/json" },
    cache: "no-store",
    credentials: "include",
  });
  const text = await res.text();
  if (!res.ok)
    throw new ApiError(
      res.status,
      `${init?.method ?? "GET"} ${path} failed: ${res.status}`,
      text,
    );
  return JSON.parse(text) as T;
}

const settingsPath = (slug: string): string =>
  `/v1/admin/agents/${encodeURIComponent(slug)}/blueprint-settings`;

export function getBlueprintSettings(slug: string): Promise<BlueprintSettings> {
  return call<BlueprintSettings>(settingsPath(slug));
}

/** `null` (or an empty list) clears a field: the instance setting applies again. */
export function saveBlueprintSettings(
  slug: string,
  settings: Readonly<Record<string, BlueprintSettingValue | null>>,
): Promise<BlueprintSettings> {
  return call<BlueprintSettings>(settingsPath(slug), {
    method: "PUT",
    body: JSON.stringify({ settings }),
  });
}

/** The findings of a 422 `invalid_blueprint_settings`, else `null`. */
export function parseBlueprintSettingIssues(
  err: unknown,
): BlueprintSettingIssue[] | null {
  if (!(err instanceof ApiError) || err.status !== 422) return null;
  try {
    const body = JSON.parse(err.body) as { error?: unknown; issues?: unknown };
    if (
      body.error !== "invalid_blueprint_settings" ||
      !Array.isArray(body.issues)
    )
      return null;
    return body.issues.filter(
      (i): i is BlueprintSettingIssue =>
        typeof i === "object" &&
        i !== null &&
        typeof (i as BlueprintSettingIssue).key === "string",
    );
  } catch {
    return null;
  }
}

/**
 * "24, 2" → [24, 2]; `undefined` when an entry is not a positive number.
 * A comma always separates entries (the field asks for whole hours or points);
 * a decimal is written with a point ("1.5").
 */
export function parseNumberListInput(raw: string): number[] | undefined {
  const parts = raw
    .split(/[,;\s]+/)
    .map((p) => p.trim())
    .filter((p) => p !== "");
  const values = parts.map((p) => Number(p));
  return values.every((v) => Number.isFinite(v) && v > 0) ? values : undefined;
}
