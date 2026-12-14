import {
  getInstalledPlugin,
  updateInstalledPluginConfig,
} from "@/lib/core/api";
import { PRIVACY_SHIELD_ID } from "@/lib/core/privacy-shield";

const TERMS_KEY = "custom_terms";
const PROMPT_MASKING_KEY = "mask_user_prompt";

/** The guard splits `custom_terms` on these two. */
const SEPARATOR = /[;\n]/;

function termsOf(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return value
    .split(SEPARATOR)
    .map((term) => term.trim())
    .filter((term) => term.length > 0);
}

export type DenyList = { terms: string[]; promptMasking: boolean };

export function isSingleTerm(term: string): boolean {
  return term.trim().length > 0 && !SEPARATOR.test(term);
}

export function listsTerm(list: DenyList, term: string): boolean {
  const needle = term.trim().toLowerCase();
  return list.terms.some((entry) => entry.toLowerCase() === needle);
}

export async function readDenyList(): Promise<DenyList> {
  const { config } = await getInstalledPlugin(PRIVACY_SHIELD_ID);
  return {
    terms: termsOf(config[TERMS_KEY]),
    promptMasking: config[PROMPT_MASKING_KEY] === "on",
  };
}

/** Reads right before writing: the setting is one string, last write wins. */
export async function addDenyTerm(term: string): Promise<void> {
  const list = await readDenyList();
  if (listsTerm(list, term)) return;
  await updateInstalledPluginConfig(PRIVACY_SHIELD_ID, {
    [TERMS_KEY]: [...list.terms, term.trim()].join("; "),
  });
}
