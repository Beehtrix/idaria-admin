/** The profiles the kernel ships (`kernel/profiles/*.yaml` in the core). */
export const BUNDLED_PROFILE_IDS = [
  "blank",
  "minimal-dev",
  "production",
] as const;

/** Catalogue key (namespace `plugins`) of a profile's translated name. */
export function profileNameKey(id: string): string {
  return `profile.name_${id.replace(/-/g, "_")}`;
}

type NameLookup = {
  (key: string): string;
  has(key: string): boolean;
};

/**
 * A bundled profile shows its name in the UI language; the kernel sends it in
 * English only. Any other profile keeps the name from its data.
 */
export function profileName(
  profile: { id: string; name: string },
  t: NameLookup,
): string {
  const key = profileNameKey(profile.id);
  return t.has(key) ? t(key) : profile.name;
}
