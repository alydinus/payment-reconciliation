import { money, parseAmount, type Lang } from "../../shared/src/i18n";
import type { TopUp } from "./api";
import { MESSAGES, type Messages } from "./messages";

export const usd = (cents: number, lang: Lang = "en") => money(lang).format(cents / 100);
export const signed = (cents: number, lang: Lang = "en") => (cents > 0 ? "+" + usd(cents, lang) : usd(cents, lang));
export const label = (value?: string) => (value ?? "").replaceAll("_", " ");

export function sentence(value?: string) {
  const text = label(value);
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

/**
 * A server code in the current language. Without a translation, it shows what the call site
 * showed before 003: `label(value)` by default, or the raw code where a site passes another fallback.
 */
export function codeLabel(t: Messages, value: string | undefined, fallback: (value?: string) => string = label): string {
  return (value !== undefined && Object.hasOwn(t.codes, value) ? t.codes[value] : undefined) ?? fallback(value);
}

/** An API error as feedback, falling back to the 001 `sentence(code)`. */
export function errorSentence(t: Messages, code: string | undefined): string {
  return (code !== undefined && Object.hasOwn(t.errors, code) ? t.errors[code] : undefined) ?? sentence(code);
}

export function topUpMessage({ amountCents, status }: Pick<TopUp, "amountCents" | "status">, lang: Lang = "en") {
  const t = MESSAGES[lang];
  return t.feedback.topUp(amountCents, status, codeLabel(t, status));
}

/** Reads the amount as text, so that no fraction of a cent is ever rounded. Returns null if it is not payable. */
export const parseCents = (amount: string): number | null => parseAmount(amount);
