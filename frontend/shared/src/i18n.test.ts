import { describe, expect, test } from "vitest";
import { LANG_KEY, money, number, oneDecimal, ownValue, parseAmount, plural, readLang, saveLang, wholeMoney } from "./i18n";

const storageWith = (value: string | null) => () => ({ getItem: (_key: string) => value });
const failing = (): never => {
  throw new Error("blocked");
};

describe("readLang", () => {
  test.each([null, "de", "EN", ""])("003 AC-3 | stored %j falls back to ru", (stored) => {
    expect(readLang(storageWith(stored))).toBe("ru");
  });

  test.each(["en", "ru"] as const)("003 AC-3 | stored %j is kept", (stored) => {
    expect(readLang(storageWith(stored))).toBe(stored);
  });

  test("003 AC-3 | ru when getting the storage throws", () => {
    expect(readLang(failing)).toBe("ru");
  });

  test("003 AC-3 | ru when getItem throws", () => {
    expect(readLang(() => ({ getItem: failing }))).toBe("ru");
  });

  test("003 AC-3 | reads under the ui-lang key", () => {
    const keys: string[] = [];
    readLang(() => ({ getItem: (key: string) => (keys.push(key), null) }));
    expect(keys).toEqual([LANG_KEY]);
    expect(LANG_KEY).toBe("ui-lang");
  });
});

describe("saveLang", () => {
  test("003 AC-3 | stores the choice under ui-lang", () => {
    const writes: [string, string][] = [];
    saveLang(() => ({ setItem: (key: string, value: string) => void writes.push([key, value]) }), "en");
    expect(writes).toEqual([["ui-lang", "en"]]);
  });

  test("003 AC-3 | does not throw when getting the storage throws", () => {
    expect(() => saveLang(failing, "en")).not.toThrow();
  });

  test("003 AC-3 | does not throw when setItem throws", () => {
    expect(() => saveLang(() => ({ setItem: failing }), "ru")).not.toThrow();
  });
});

describe("formatting", () => {
  // Node's ICU uses U+00A0 (no-break space) both for ru-RU grouping and before the currency sign.
  test("003 FR-7 | money", () => {
    expect(money("en").format(80)).toBe("$80.00");
    expect(money("ru").format(80)).toBe("80,00\u00a0$");
    expect(money("ru").format(1234.5)).toBe("1\u00a0234,50\u00a0$");
  });

  test("003 FR-7 | wholeMoney", () => {
    expect(wholeMoney("ru").format(25)).toBe("25\u00a0$");
    expect(wholeMoney("en").format(25)).toBe("$25");
  });

  test("003 FR-7 | number", () => {
    expect(number("ru").format(1284)).toBe("1\u00a0284");
    expect(number("en").format(1284)).toBe("1,284");
  });

  test("003 FR-7 | oneDecimal", () => {
    expect(oneDecimal("ru").format(4.7)).toBe("4,7");
    expect(oneDecimal("en").format(4.7)).toBe("4.7");
    expect(oneDecimal("en").format(5)).toBe("5.0");
  });
});

describe("plural", () => {
  const ru = { one: "товар", few: "товара", many: "товаров", other: "товара" };
  const en = { one: "product", other: "products" };

  test.each([
    [1, "товар"],
    [2, "товара"],
    [5, "товаров"],
    [11, "товаров"],
    [21, "товар"],
    [22, "товара"],
  ])("003 FR-7 | ru %i -> %s", (count, form) => {
    expect(plural("ru", count, ru)).toBe(form);
  });

  test.each([
    [1, "product"],
    [2, "products"],
    [5, "products"],
    [11, "products"],
    [21, "products"],
    [22, "products"],
  ])("003 FR-7 | en %i -> %s", (count, form) => {
    expect(plural("en", count, en)).toBe(form);
  });
});

describe("parseAmount", () => {
  test.each([
    ["25,50", 2550],
    ["25.50", 2550],
    ["0,01", 1],
    ["10000,00", 1_000_000],
    [" 7,5 ", 750],
    ["1", 100],
  ])("003 AC-6 | %j -> %i cents", (input, cents) => {
    expect(parseAmount(input)).toBe(cents);
  });

  test.each(["0,001", "10000,01", "1,000", "1 000", "1,000.00", ",5", "1,", "", "0", "-1"])(
    "003 AC-6 | %j is rejected",
    (input) => {
      expect(parseAmount(input)).toBeNull();
    },
  );
});

describe("ownValue", () => {
  const map: Readonly<Record<string, string>> = { paid: "оплачен" };

  test("003 FR-6 | returns an own value", () => {
    expect(ownValue(map, "paid")).toBe("оплачен");
  });

  test.each(["constructor", "toString", "__proto__", "hasOwnProperty", "missing"])(
    "003 FR-6 | %j gives undefined",
    (key) => {
      expect(ownValue(map, key)).toBeUndefined();
    },
  );

  test("003 FR-6 | an undefined key gives undefined", () => {
    expect(ownValue(map, undefined)).toBeUndefined();
  });
});
