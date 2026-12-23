import { describe, expect, test } from "vitest";
import { money, number, wholeMoney } from "../../shared/src/i18n";
import { codeLabel, errorSentence, label, signed, topUpMessage, usd } from "./format";
import { API_ERRORS, en, ru, SERVER_CODES, type Messages } from "./messages";
// Read as raw text through Vite, because the type check has no Node types. Paths are relative to this file.
import schema from "../../../shop/src/main/resources/schema.sql?raw";

const outcomeFiles: Record<string, string> = import.meta.glob("../../../shop/src/main/java/**/Outcome.java",
  { query: "?raw", import: "default", eager: true });

/** Sample arguments for every function in the dictionaries, keyed by its path. */
function call(path: string, fn: (...args: never[]) => unknown): unknown {
  const args: Record<string, unknown[]> = {
    "header.signedInAs": ["shopper"],
    "store.count": [2, "Audio"],
    "store.nothingMatches": ["toaster", "Audio"],
    "store.saveToWishlist": ["Arc Studio headphones"],
    "store.reviews": [5],
    "account.quickAmount": [25],
    "account.quickFill": [25],
    "account.pay": [8000],
    "feedback.insufficientFunds": [500],
    "feedback.topUp": [400, "pending", "pending"],
    "runs.started": ["run-id"],
    "runs.note": [2, 5],
    "runs.counts": [5, 2, 1],
  };
  const sample = args[path];
  if (!sample) throw new Error("No sample arguments for " + path);
  return (fn as (...a: unknown[]) => unknown)(...sample);
}

/** Every leaf as [path, value], with functions called on their sample arguments. */
function leaves(value: unknown, path = ""): [string, unknown][] {
  if (typeof value === "function") return [[path, call(path, value as (...args: never[]) => unknown)]];
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) => leaves(item, path ? path + "." + key : key));
  }
  return [[path, value]];
}

/** The key structure, with array lengths and function arity, excluding the server-code maps. */
function shape(value: unknown): unknown {
  if (typeof value === "function") return "fn/" + value.length;
  if (Array.isArray(value)) return value.map(shape);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== "codes" && key !== "errors")
      .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, shape(item)]));
  }
  return typeof value;
}

const forms = [1, 2, 5, 11, 21, 22];

describe("003 AC-4 | both dictionaries are complete", () => {
  test("003 AC-4 | en and ru have the same keys at every depth, apart from codes and errors", () => {
    expect(shape(ru)).toEqual(shape(en));
  });

  test("003 AC-4 | no value is empty in either language", () => {
    for (const dictionary of [en, ru]) {
      const { codes, errors, ...rest } = dictionary;
      for (const [path, value] of [...leaves(rest), ...leaves(codes, "codes"), ...leaves(errors, "errors")]) {
        expect(typeof value, path).toBe("string");
        expect((value as string).trim(), path).not.toBe("");
      }
    }
  });

  test("003 AC-4 | English leaves the code maps empty, so it keeps the 001 fallbacks", () => {
    expect(en.codes).toEqual({});
    expect(en.errors).toEqual({});
    expect(codeLabel(en, "completed_with_issues")).toBe("completed with issues");
    expect(codeLabel(en, "invalid_record", (value) => value ?? "")).toBe("invalid_record");
    expect(errorSentence(en, "already_paid")).toBe("Already paid.");
  });

  test("003 AC-4 | every server code has a Russian label and every API error a Russian sentence", () => {
    for (const code of SERVER_CODES) expect(Object.hasOwn(ru.codes, code), code).toBe(true);
    for (const code of API_ERRORS) expect(Object.hasOwn(ru.errors, code), code).toBe(true);
    expect(Object.keys(ru.codes).sort()).toEqual([...new Set(SERVER_CODES)].sort());
  });

  test("003 AC-4 | unknown and prototype codes fall back per call site in Russian too", () => {
    expect(codeLabel(ru, "refunded")).toBe("refunded");
    expect(codeLabel(ru, "some_new_code")).toBe("some new code");
    expect(codeLabel(ru, "some_new_code", (value) => value ?? "")).toBe("some_new_code");
    expect(codeLabel(ru, "constructor")).toBe("constructor");
    expect(codeLabel(ru, undefined)).toBe("");
    expect(errorSentence(ru, "brand_new_error")).toBe("Brand new error.");
    expect(errorSentence(ru, "toString")).toBe("ToString.");
    expect(codeLabel(ru, "paid")).toBe("оплачен");
    expect(errorSentence(ru, "already_paid")).toBe("Заказ уже оплачен.");
  });
});

describe("003 AC-4 | SERVER_CODES cannot drift from the server", () => {
  test("003 AC-4 | every status, source and outcome value in schema.sql is listed", () => {
    const values = [...schema.matchAll(/\b(?:status|source|outcome)\s+IN\s*\(([^)]*)\)/gi)]
      .flatMap((match) => [...match[1]!.matchAll(/'([^']+)'/g)].map((value) => value[1]!));
    expect(values.length).toBeGreaterThanOrEqual(15);
    for (const value of values) expect(SERVER_CODES, value).toContain(value);
  });

  test("003 AC-4 | every Outcome.java reason is listed", () => {
    const sources = Object.values(outcomeFiles);
    expect(sources).toHaveLength(1);
    const body = /enum\s+Outcome\s*\{([^;]*);/.exec(sources[0]!)?.[1] ?? "";
    const reasons = [...body.matchAll(/\b([A-Z][A-Z_]*)\b/g)].map((match) => match[1]!.toLowerCase());
    expect(reasons.length).toBeGreaterThanOrEqual(10);
    for (const reason of reasons) expect(SERVER_CODES, reason).toContain(reason);
  });
});

describe("003 FR-7 | plural forms", () => {
  const byCount = (fn: (n: number) => string) => forms.map(fn);

  test("003 FR-7 | catalog count, with and without a category", () => {
    expect(byCount((n) => ru.store.count(n, null))).toEqual(
      ["1 товар", "2 товара", "5 товаров", "11 товаров", "21 товар", "22 товара"]);
    expect(ru.store.count(21, "Аудио")).toBe("21 товар в категории «Аудио»");
    expect(ru.store.count(5, "Аудио")).toBe("5 товаров в категории «Аудио»");
    expect(byCount((n) => en.store.count(n, null))).toEqual(
      ["1 product", "2 products", "5 products", "11 products", "21 products", "22 products"]);
    expect(en.store.count(1, "Audio")).toBe("1 product in Audio");
    expect(en.store.count(2, "Audio")).toBe("2 products in Audio");
  });

  test("003 FR-7 | Showing X of Y runs", () => {
    const tail = ": последний и недавние, которые восстановили зачисления или завершились с проблемами.";
    expect(byCount((n) => ru.runs.note(1, n))).toEqual([
      "Показано 1 из 1 запуска" + tail, "Показано 1 из 2 запусков" + tail, "Показано 1 из 5 запусков" + tail,
      "Показано 1 из 11 запусков" + tail, "Показано 1 из 21 запуска" + tail, "Показано 1 из 22 запусков" + tail,
    ]);
    expect(en.runs.note(20, 22)).toBe(
      "Showing 20 of 22 runs: the latest, plus recent ones that recovered credits or had problems.");
    expect(en.runs.note(1, 1)).toBe(
      "Showing 1 of 1 run: the latest, plus recent ones that recovered credits or had problems.");
  });

  test("003 FR-7 | run counts", () => {
    expect(byCount((n) => ru.runs.counts(n, n, n))).toEqual([
      "1 платёж проверен · 1 восстановлен · 1 уже обработан",
      "2 платежа проверено · 2 восстановлено · 2 уже обработано",
      "5 платежей проверено · 5 восстановлено · 5 уже обработано",
      "11 платежей проверено · 11 восстановлено · 11 уже обработано",
      "21 платёж проверен · 21 восстановлен · 21 уже обработан",
      "22 платежа проверено · 22 восстановлено · 22 уже обработано",
    ]);
    expect(ru.runs.counts(1284, 0, 0)).toBe(number("ru").format(1284) + " платежа проверено · 0 восстановлено · 0 уже обработано");
    expect(byCount((n) => en.runs.counts(n, 1, 2))).toEqual(
      forms.map((n) => n + " scanned · 1 recovered · 2 already processed"));
    expect(en.runs.counts(1284, 0, 0)).toBe("1284 scanned · 0 recovered · 0 already processed");
  });

  test("003 FR-7 | review counts and the rating text", () => {
    expect(byCount(ru.store.reviews)).toEqual([" отзыв", " отзыва", " отзывов", " отзывов", " отзыв", " отзыва"]);
    expect(byCount(en.store.reviews)).toEqual([" review", " reviews", " reviews", " reviews", " reviews", " reviews"]);
    expect(ru.store.outOf5).toBe(" из 5,");
    expect(en.store.outOf5).toBe(" out of 5,");
    expect(en.store.rated).toBe("Rated ");
  });
});

describe("003 NFR-1 | English is exactly the 001 and 002 text", () => {
  test("003 NFR-1 | key English strings", () => {
    expect(en.title).toBe("Northwire · Electronics");
    expect(en.header.signedInAs("shopper")).toBe("Signed in as shopper");
    expect(en.header.signOut).toBe("Sign out");
    expect(en.signIn.submit).toBe("Sign in");
    expect(en.feedback.orderPaid).toBe("Order paid.");
    expect(en.account.pay(8000)).toBe("Pay $80.00");
    expect(en.account.addFunds).toBe("Add funds");
    expect(en.account.quickAmount(50)).toBe("$50");
    expect(en.account.quickFill(50)).toBe("50.00");
    expect(en.feedback.amountInvalid).toBe("Enter an amount from $0.01 to $10,000.00 with up to two decimal places.");
    expect(en.feedback.unknownOutcome).toBe("Could not confirm the outcome. Submit the same request to retry safely.");
    expect(en.feedback.insufficientFunds(2000)).toBe("Insufficient funds. Add $20.00 to pay for this order.");
    expect(en.feedback.sessionChanged).toBe("Your session changed. Sign in to continue.");
    expect(en.store.nothingMatches("toaster", "Audio")).toBe("Nothing matches “toaster” in Audio.");
    expect(en.store.nothingMatches("", null)).toBe("Nothing matches.");
    expect(en.store.saveToWishlist("Arc Studio headphones")).toBe("Save Arc Studio headphones to wishlist");
    expect(en.runs.started("abc")).toBe("Run started · abc");
    expect(en.headings.orders).toEqual(["Item", "Order ID", "Price", "Status", "Created", "Payment"]);
    expect(topUpMessage({ amountCents: 400, status: "confirmed" })).toBe("Top-up of $4.00 is confirmed.");
    expect(topUpMessage({ amountCents: 400, status: "failed" }, "en")).toBe("Top-up of $4.00 has failed.");
  });
});

describe("003 FR-7 and FR-9 | Russian money and amounts", () => {
  test("003 FR-7 | money follows the language", () => {
    expect(usd(8000, "ru")).toBe(money("ru").format(80));
    expect(usd(8000, "ru")).toBe("80,00\u00a0$");
    expect(signed(6000, "ru")).toBe("+" + money("ru").format(60));
    expect(ru.account.pay(8000)).toBe("Оплатить " + money("ru").format(80));
    expect(ru.account.quickAmount(25)).toBe(wholeMoney("ru").format(25));
    expect(ru.account.quickFill(25)).toBe("25,00");
  });

  test("003 FR-9 | the validation message states the limits in the Russian money format", () => {
    expect(ru.feedback.amountInvalid).toContain(money("ru").format(0.01));
    expect(ru.feedback.amountInvalid).toContain(money("ru").format(10000));
  });

  test("003 FR-5 | the top-up message uses the Russian status label", () => {
    expect(topUpMessage({ amountCents: 400, status: "pending" }, "ru")).toBe("Пополнение на " + money("ru").format(4) + ": в обработке.");
    expect(topUpMessage({ amountCents: 400, status: "failed" }, "ru")).toBe("Пополнение на " + money("ru").format(4) + ": отклонено.");
    expect(topUpMessage({ amountCents: 400, status: "odd_state" }, "ru")).toContain(": odd state.");
  });
});

describe("003 AC-5 | order payment text in both languages", () => {
  const differs = (ruText: string, enText: string) => {
    expect(ruText.trim()).not.toBe("");
    expect(enText.trim()).not.toBe("");
    expect(ruText).not.toBe(enText);
  };

  test("003 AC-5 | order paid", () => {
    expect(en.feedback.orderPaid).toBe("Order paid.");
    expect(ru.feedback.orderPaid).toBe("Заказ оплачен.");
    differs(ru.feedback.orderPaid, en.feedback.orderPaid);
  });

  test("003 AC-5 | insufficient funds states the missing amount in each money format", () => {
    expect(en.feedback.insufficientFunds(2050)).toBe("Insufficient funds. Add $20.50 to pay for this order.");
    const russian = ru.feedback.insufficientFunds(2050);
    expect(russian).toContain("20,50\u00a0$");
    expect(russian).toContain(money("ru").format(20.5));
    expect(russian).not.toContain("$20.50");
    expect(russian.startsWith("Недостаточно средств.")).toBe(true);
    differs(russian, en.feedback.insufficientFunds(2050));
  });

  test("003 AC-5 | the Pay and Retry button wording", () => {
    expect(en.account.pay(8000)).toBe("Pay $80.00");
    expect(en.account.retryPay).toBe("Retry payment request");
    const pay = ru.account.pay(8000);
    expect(pay.startsWith("Оплатить")).toBe(true);
    expect(pay).toContain("80,00\u00a0$");
    differs(pay, en.account.pay(8000));
    differs(ru.account.retryPay, en.account.retryPay);
  });
});

describe("003 contracts | Russian words the tests rely on stay unique", () => {
  const buttons = (t: Messages) => [
    t.header.signOut, t.signIn.submit, t.store.all, t.store.clearFilters, t.account.addFunds, t.account.pay(8000),
    t.account.retryPay, t.runs.start, ...[25, 50, 100].map(t.account.quickAmount),
  ];

  test("003 contracts | only one button each says Войти, Выйти or Пополнить, and Pay starts with its own word", () => {
    const names = buttons(ru);
    for (const word of ["Войти", "Выйти", "Пополнить"]) {
      expect(names.filter((name) => name.includes(word)), word).toHaveLength(1);
    }
    const payWord = ru.account.pay(8000).split(" ")[0]!;
    expect(names.filter((name: string) => name.startsWith(payWord))).toHaveLength(1);
    expect(ru.account.retryPay.startsWith(payWord)).toBe(false);
  });

  test("003 contracts | the switcher group name has no word the English tests match", () => {
    for (const t of [en, ru]) {
      for (const word of ["Sign", "Mode", "Status", "Delivery", "Password", "Username", "Amount", "Pay", "Add funds"]) {
        expect(t.langGroup).not.toContain(word);
      }
    }
  });

  test("003 FR-6 | label still turns underscores into spaces", () => {
    expect(label("completed_with_issues")).toBe("completed with issues");
  });
});
