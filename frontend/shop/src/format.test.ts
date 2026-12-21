import { describe, expect, test } from "vitest";
import { parseCents, sentence, signed, topUpMessage } from "./format";

describe("AC-2 | amounts are exact cents within the limits", () => {
  test.each([["0.01", 1], ["1", 100], ["1.5", 150], ["19.99", 1999], [" 100.00 ", 10000], ["10000", 1000000], ["10000.00", 1000000]])(
    "accepts %j", (text, cents) => expect(parseCents(text)).toBe(cents));
  test.each(["", "0", "0.00", "-1", "+1", "abc", "1.001", "10000.01", "100000", "1e3", "1,000", ".5", "1.", "0x10", "NaN"])(
    "rejects %j", (text) => expect(parseCents(text)).toBeNull());
});

test("FR-6 | history shows the sign of every change", () => {
  expect(signed(6000)).toBe("+$60.00");
  expect(signed(-8000)).toBe("-$80.00");
});

test("FR-1 | feedback names the amount and the state", () => {
  expect(topUpMessage({ amountCents: 400, status: "pending" })).toBe("Top-up of $4.00 is pending.");
  expect(topUpMessage({ amountCents: 400, status: "failed" })).toBe("Top-up of $4.00 has failed.");
  expect(sentence("already_paid")).toBe("Already paid.");
});
