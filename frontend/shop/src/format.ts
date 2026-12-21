import type { TopUp } from "./api";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const usd = (cents: number) => money.format(cents / 100);
export const signed = (cents: number) => (cents > 0 ? "+" + usd(cents) : usd(cents));
export const label = (value?: string) => (value ?? "").replaceAll("_", " ");

export function sentence(value?: string) {
  const text = label(value);
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

export function topUpMessage({ amountCents, status }: Pick<TopUp, "amountCents" | "status">) {
  return "Top-up of " + usd(amountCents) + (status === "failed" ? " has " : " is ") + label(status) + ".";
}

/** Reads the amount as text, so that no fraction of a cent is ever rounded. Returns null if it is not payable. */
export function parseCents(amount: string): number | null {
  const match = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents >= 1 && cents <= 1_000_000 ? cents : null;
}
