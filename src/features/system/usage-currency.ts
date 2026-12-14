import type { FxRate } from "./api";

export type DisplayCurrency = "EUR" | "USD";

export const DISPLAY_CURRENCIES: readonly DisplayCurrency[] = ["EUR", "USD"];

/** EUR first for a German administrator, the ledger's USD for everyone else. */
export function defaultCurrency(locale: string): DisplayCurrency {
  return locale === "de" ? "EUR" : "USD";
}

/** EUR only with a rate to convert by; otherwise the ledger's USD. */
export function eurPerUsdFor(
  currency: DisplayCurrency,
  fx: FxRate | null | undefined,
): number | null {
  if (currency !== "EUR" || !fx) return null;
  return Number.isFinite(fx.eurPerUsd) && fx.eurPerUsd > 0
    ? fx.eurPerUsd
    : null;
}
