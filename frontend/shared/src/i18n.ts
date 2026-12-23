/** Languages, the saved choice and locale-aware formatting shared by the shop and operator pages. */

export type Lang = "ru" | "en";
export const LANGS: readonly Lang[] = ["ru", "en"];
export const DEFAULT_LANG: Lang = "ru";
export const LANG_KEY = "ui-lang";

/**
 * The saved language, or Russian when there is none, it is unknown or storage fails. Takes a
 * function because reading `window.localStorage` itself can throw a SecurityError.
 */
export function readLang(getStorage: () => Pick<Storage, "getItem">): Lang {
  try {
    const stored = getStorage().getItem(LANG_KEY);
    if (stored === "ru" || stored === "en") return stored;
  } catch {
    // Blocked or broken storage: fall back to the default.
  }
  return DEFAULT_LANG;
}

/** Saves the choice. A storage failure only means it is not remembered. */
export function saveLang(getStorage: () => Pick<Storage, "setItem">, lang: Lang): void {
  try {
    getStorage().setItem(LANG_KEY, lang);
  } catch {
    // The page keeps working in the chosen language for this view.
  }
}

export const locale = (lang: Lang) => (lang === "ru" ? "ru-RU" : "en-US");

function cached<T>(make: (lang: Lang) => T): (lang: Lang) => T {
  const cache = new Map<Lang, T>();
  return (lang) => {
    let value = cache.get(lang);
    if (value === undefined) {
      value = make(lang);
      cache.set(lang, value);
    }
    return value;
  };
}

/** USD in the language's format: "80,00 $" or "$80.00". */
export const money = cached((lang) => new Intl.NumberFormat(locale(lang), { style: "currency", currency: "USD" }));

/** USD with no fraction digits, for quick-amount buttons: "25 $" or "$25". */
export const wholeMoney = cached((lang) => new Intl.NumberFormat(locale(lang), {
  style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 0,
}));

/** One fraction digit, as toFixed(1) showed it: "4,7" or "4.7". */
export const oneDecimal = cached((lang) => new Intl.NumberFormat(locale(lang), {
  minimumFractionDigits: 1, maximumFractionDigits: 1,
}));

/** A grouped integer: "1 284" or "1,284". */
export const number = cached((lang) => new Intl.NumberFormat(locale(lang)));

const pluralRules = cached((lang) => new Intl.PluralRules(locale(lang)));

/** Russian needs one, few and many. English needs one and other. */
export interface PluralForms { one: string; few?: string; many?: string; other: string }

export function plural(lang: Lang, count: number, forms: PluralForms): string {
  switch (pluralRules(lang).select(count)) {
    case "one": return forms.one;
    case "few": return forms.few ?? forms.other;
    case "many": return forms.many ?? forms.other;
    default: return forms.other;
  }
}

/** The map's own value for the key, or undefined, so a key such as "constructor" never reads the prototype. */
export function ownValue<V>(map: Readonly<Record<string, V>>, key: string | undefined): V | undefined {
  return key !== undefined && Object.hasOwn(map, key) ? map[key] : undefined;
}

/**
 * Reads an amount as text, so no fraction of a cent is ever rounded. A dot or a comma is the
 * decimal separator. Returns the cents, or null unless it is from $0.01 to $10,000.00.
 */
export function parseAmount(amount: string): number | null {
  const match = /^(\d{1,5})(?:[.,](\d{1,2}))?$/.exec(amount.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents >= 1 && cents <= 1_000_000 ? cents : null;
}
