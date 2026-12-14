/**
 * ADR 0239 — a Builder setup field's label and help in the UI locale. A field
 * with a translation (`label_localized`, `help_localized`) is edited in the
 * current locale and keeps the other one; codegen prefers the translation, so
 * editing only the plain text would be lost. Without a translation the plain
 * `label` / `description` stay what the editor writes.
 */
import type { SetupField } from "@/lib/core/builder-types";

type Locale = "en" | "de";

const asLocale = (locale: string): Locale => (locale === "de" ? "de" : "en");

export function fieldLabel(field: SetupField, locale: string): string {
  return field.label_localized?.[asLocale(locale)] ?? field.label ?? "";
}

export function fieldHelp(field: SetupField, locale: string): string {
  return (
    field.help_localized?.[asLocale(locale)] ??
    field.help ??
    field.description ??
    ""
  );
}

export function labelPatch(
  field: SetupField,
  locale: string,
  text: string,
): Partial<SetupField> {
  if (!field.label_localized) return { label: text || undefined };
  return {
    label_localized: { ...field.label_localized, [asLocale(locale)]: text },
  };
}

export function helpPatch(
  field: SetupField,
  locale: string,
  text: string,
): Partial<SetupField> {
  if (field.help_localized) {
    return {
      help_localized: { ...field.help_localized, [asLocale(locale)]: text },
    };
  }
  // `help` wins over `description` in codegen, so edit the one that counts;
  // clearing it clears the fallback too, or `description` would show again.
  if (field.help !== undefined) {
    return text ? { help: text } : { help: undefined, description: undefined };
  }
  return { description: text || undefined };
}
