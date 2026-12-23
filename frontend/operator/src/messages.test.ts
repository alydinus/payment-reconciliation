import { describe, expect, test } from "vitest";
import { OPERATOR_CODES, codeLabel, describeCode, en, ru, type Messages } from "./messages";
// Read as raw text through Vite, because the type check has no Node types. Paths are relative to this file.
import schema from "../../../operator/src/main/resources/schema.sql?raw";

const controllerFiles: Record<string, string> = import.meta.glob("../../../operator/src/main/java/**/DemoController.java",
  { query: "?raw", import: "default", eager: true });

const operatorSources: Record<string, string> = import.meta.glob("../../../operator/src/main/java/reconciliation/operator/*.java",
  { query: "?raw", import: "default", eager: true });

/**
 * ApiException codes the page never shows: only the shop's service API (PUT and GET /payments)
 * throws them, and the page never calls it.
 */
const SHOP_API_ONLY = new Set(["invalid_cursor", "registration_conflict"]);

// Maps that English leaves empty on purpose, so it keeps showing raw codes.
const CODE_MAPS = new Set(["codes"]);

/** Every key path, with functions as leaves. Skips the exempt code maps at the top level. */
function shape(value: unknown, path = ""): string[] {
  if (value === null || typeof value !== "object") return [path];
  return Object.entries(value).flatMap(([key, inner]) =>
    path === "" && CODE_MAPS.has(key) ? [] : shape(inner, path ? path + "." + key : key));
}

/** Every string leaf, and every function leaf called with a sample, so no value is empty. */
function leaves(value: unknown, path = ""): [string, unknown][] {
  if (typeof value === "function") return [[path, value(1)], [path + "(5)", value(5)]];
  if (value === null || typeof value !== "object") return [[path, value]];
  return Object.entries(value).flatMap(([key, inner]) => leaves(inner, path ? path + "." + key : key));
}

const SAMPLES = [1, 2, 5, 11, 21, 22];

describe("003 operator dictionaries", () => {
  test("003 AC-4 | English and Russian have the same keys at every depth, apart from the code map", () => {
    expect(shape(ru).sort()).toEqual(shape(en).sort());
    expect(Object.keys(en.codes)).toEqual([]);
  });

  test("003 AC-4 | no value is empty in either language", () => {
    for (const dictionary of [en, ru]) {
      for (const [path, value] of leaves(dictionary)) {
        expect(typeof value, path).toBe("string");
        expect((value as string).trim(), path).not.toBe("");
      }
    }
  });

  test("003 AC-4 | Russian words every operator code, and English keeps today's output", () => {
    for (const code of OPERATOR_CODES.errors) {
      expect(Object.hasOwn(ru.errors, code), code).toBe(true);
      expect(describeCode(ru, code)).not.toBe(describeCode(en, code));
    }
    for (const code of [...OPERATOR_CODES.statuses, ...OPERATOR_CODES.delivery, ...OPERATOR_CODES.modes]) {
      expect(Object.hasOwn(ru.codes, code), code).toBe(true);
      expect(codeLabel(ru, code), code).not.toBe(code);
      expect(codeLabel(en, code), code).toBe(code);
    }
  });

  test("004 AC-14 | English and Russian word every error code and the network message", () => {
    for (const code of OPERATOR_CODES.errors) {
      for (const t of [en, ru]) {
        expect(Object.hasOwn(t.errors, code), code).toBe(true);
        expect(describeCode(t, code), code).not.toBe(code);
      }
    }
    for (const t of [en, ru]) {
      expect(t.network.trim()).not.toBe("");
      expect(t.network).not.toMatch(/fetch|JSON|token/i);
    }
    expect(ru.network).not.toBe(en.network);
  });

  test("003 FR-6 | an unknown code falls back to the raw code in both languages", () => {
    for (const t of [en, ru]) {
      expect(codeLabel(t, "settled_later")).toBe("settled_later");
      expect(describeCode(t, "run_busy")).toBe("run_busy");
      expect(codeLabel(t, "constructor")).toBe("constructor");
      expect(describeCode(t, "toString")).toBe("toString");
    }
  });

  test("003 FR-7 | the cents suffix uses Russian plural forms and keeps today's English text", () => {
    expect(SAMPLES.map(ru.cents)).toEqual([" цент", " цента", " центов", " центов", " цент", " цента"]);
    for (const count of SAMPLES) expect(en.cents(count)).toBe(" cents");
  });

  test("003 NFR-1 | English strings equal today's text", () => {
    const today: Partial<Record<keyof Messages, string>> = {
      title: "Ledgerline Sandbox · Payments",
      heading: "Sandbox payments",
      username: "Username",
      password: "Password",
      signIn: "Sign in",
      mode: "Mode",
      setMode: "Set mode",
      shopRef: "Shop reference",
      status: "Status",
      delivery: "Delivery",
      apply: "Apply",
      refresh: "Refresh payments",
      allPayments: "All payments",
      paymentUpdated: "Payment updated.",
    };
    for (const [key, text] of Object.entries(today)) expect(en[key as keyof Messages], key).toBe(text);
    expect(en.statusTitles).toEqual({ pending: "Pending", confirmed: "Confirmed", failed: "Failed" });
    expect(en.modeSet(codeLabel(en, "manual"))).toBe("Mode set to manual.");
    expect(describeCode(en, "invalid_transition")).toBe("The payment's current state does not allow this change.");
    expect(describeCode(en, "unauthorized")).toBe("Sign-in failed or expired. Sign in again.");
  });

  test("003 NFR-5 | the switcher's group name avoids every word the browser tests match", () => {
    for (const t of [en, ru]) {
      expect(t.langGroup).not.toMatch(/mode|status|delivery|password|username|sign|apply|refresh/i);
    }
  });

  test("003 FR-4 | Russian field labels stay unique, so each label finds one control", () => {
    const labels = [ru.username, ru.password, ru.mode, ru.shopRef, ru.status, ru.delivery];
    for (const label of labels) {
      expect(labels.filter((other) => other.toLowerCase().includes(label.toLowerCase())), label).toEqual([label]);
    }
    const buttons = [ru.signIn, ru.setMode, ru.apply, ru.refresh, "RU", "EN"];
    for (const button of buttons) {
      expect(buttons.filter((other) => other.toLowerCase().includes(button.toLowerCase())), button).toEqual([button]);
    }
  });
});

describe("003 AC-4 | OPERATOR_CODES cannot drift from the server", () => {
  const known = (code: string) => {
    const all: readonly string[] = [...OPERATOR_CODES.statuses, ...OPERATOR_CODES.delivery, ...OPERATOR_CODES.modes];
    expect(all, code).toContain(code);
    expect(Object.hasOwn(ru.codes, code), code).toBe(true);
  };

  test("003 AC-4 | every status and delivery value in schema.sql is listed and worded in Russian", () => {
    const values = [...schema.matchAll(/\b(?:status|delivery)\s+IN\s*\(([^)]*)\)/gi)]
      .flatMap((match) => [...match[1]!.matchAll(/'([^']*)'/g)].map((value) => value[1]!))
      // '' is the stored "no delivery chosen yet", never shown as a code.
      .filter((value) => value !== "");
    expect(values.length).toBeGreaterThanOrEqual(6);
    for (const value of values) known(value);
  });

  test("003 AC-4 | every DemoController delivery and mode is listed and worded in Russian", () => {
    const sources = Object.values(controllerFiles);
    expect(sources).toHaveLength(1);
    const source = sources[0]!;
    const deliveries = [.../DELIVERIES\s*=\s*Set\.of\(([^)]*)\)/.exec(source)?.[1]?.matchAll(/"([^"]+)"/g) ?? []]
      .map((match) => match[1]!);
    expect(deliveries.length).toBeGreaterThanOrEqual(4);
    for (const delivery of deliveries) {
      expect(OPERATOR_CODES.delivery as readonly string[], delivery).toContain(delivery);
      known(delivery);
    }
    const modes = [...new Set([...source.matchAll(/"([^"]+)"\.equals\(input\.mode\(\)\)/g)].map((match) => match[1]!))];
    expect(modes.length).toBeGreaterThanOrEqual(2);
    for (const mode of modes) {
      expect(OPERATOR_CODES.modes as readonly string[], mode).toContain(mode);
      known(mode);
    }
  });
});

describe("004 AC-14 | OPERATOR_CODES.errors cannot drift from the operator's errors", () => {
  const thrown = (source: string) =>
    [...source.matchAll(/new\s+ApiException\(\s*HttpStatus\.\w+\s*,\s*"([^"]+)"\s*\)/g)].map((match) => match[1]!);
  const codes = [...new Set(Object.values(operatorSources).flatMap(thrown))];

  test("004 AC-14 | every ApiException code the operator throws is listed, apart from the shop API's own", () => {
    expect(Object.keys(operatorSources).length).toBeGreaterThanOrEqual(5);
    expect(codes).toEqual(expect.arrayContaining(["unauthorized", "invalid_mode", "invalid_delivery"]));
    for (const code of codes) {
      if (SHOP_API_ONLY.has(code)) continue;
      expect(OPERATOR_CODES.errors as readonly string[], code).toContain(code);
    }
  });

  test("004 AC-14 | every exempt code is still thrown, so the exemption list cannot go stale", () => {
    for (const code of SHOP_API_ONLY) expect(codes, code).toContain(code);
  });
});
