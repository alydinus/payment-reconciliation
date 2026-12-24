// @vitest-environment jsdom
import { afterEach, describe, expect, test } from "vitest";
import type { Reply, Request } from "./api";
import { hasIntent, submitIntent } from "./intents";

/** One scripted outcome per call: a reply, or an error the request throws (a lost reply). */
type Outcome = Reply<unknown> | Error;

/** A request double that records the key of every call and plays the outcomes in order. */
function scripted(...outcomes: Outcome[]) {
  const keys: (string | undefined)[] = [];
  const paths: string[] = [];
  const request = (async (path: string, _body?: object, key?: string) => {
    paths.push(path);
    keys.push(key);
    const next = outcomes.shift();
    if (!next) throw new Error("no scripted outcome left");
    if (next instanceof Error) throw next;
    return next;
  }) as Request;
  return { request, keys, paths };
}

const reply = (status: number, data: object = {}): Reply<unknown> => ({ ok: status >= 200 && status < 300, status, data });

afterEach(() => sessionStorage.clear());

describe("intent keys", () => {
  test("001 AC-12 | the key is reused after a thrown error (lost reply)", async () => {
    const { request, keys } = scripted(new TypeError("Failed to fetch"), reply(201, { id: "t1" }));
    expect(await submitIntent(request, "alice", "/api/top-ups", { amountCents: 100 }, "top-up:100")).toBe("unknown");
    expect(hasIntent("alice", "top-up:100")).toBe(true);
    const second = await submitIntent(request, "alice", "/api/top-ups", { amountCents: 100 }, "top-up:100");
    expect(second).toEqual(reply(201, { id: "t1" }));
    expect(keys[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(keys[1]).toBe(keys[0]);
  });

  test("001 AC-12 | the key is reused after a 5xx reply", async () => {
    const { request, keys } = scripted(reply(503, { error: "storage_unavailable" }), reply(200));
    expect(await submitIntent(request, "alice", "/api/top-ups", {}, "top-up:1")).toBe("unknown");
    expect(hasIntent("alice", "top-up:1")).toBe(true);
    await submitIntent(request, "alice", "/api/top-ups", {}, "top-up:1");
    expect(keys[1]).toBe(keys[0]);
  });

  test("001 AC-12 | the key is dropped after a 2xx reply, so the next intent gets a new key", async () => {
    const { request, keys } = scripted(reply(201), reply(201));
    const first = await submitIntent(request, "alice", "/api/top-ups", {}, "top-up:1");
    expect(first).toEqual(reply(201));
    expect(hasIntent("alice", "top-up:1")).toBe(false);
    await submitIntent(request, "alice", "/api/top-ups", {}, "top-up:1");
    expect(keys[1]).not.toBe(keys[0]);
  });

  test("001 AC-12 | the key is dropped after a 4xx reply other than 401 or 403", async () => {
    for (const status of [400, 404, 409]) {
      const { request, keys } = scripted(reply(status, { error: "x" }), reply(200));
      const result = await submitIntent(request, "alice", "/api/orders/o/pay", {}, "order-" + status);
      expect(result).toEqual(reply(status, { error: "x" }));
      expect(hasIntent("alice", "order-" + status)).toBe(false);
      await submitIntent(request, "alice", "/api/orders/o/pay", {}, "order-" + status);
      expect(keys[1]).not.toBe(keys[0]);
    }
  });

  test("001 AC-12 | a 401 or 403 reply is denied and keeps the key", async () => {
    for (const status of [401, 403]) {
      const { request, keys } = scripted(reply(status, { error: "unauthenticated" }), reply(200));
      expect(await submitIntent(request, "alice", "/api/top-ups", {}, "k" + status)).toBe("denied");
      expect(hasIntent("alice", "k" + status)).toBe(true);
      await submitIntent(request, "alice", "/api/top-ups", {}, "k" + status);
      expect(keys[1]).toBe(keys[0]);
    }
  });

  test("001 AC-12 | keys are kept per user and per intent", async () => {
    const lost = () => new TypeError("Failed to fetch");
    const { request, keys, paths } = scripted(lost(), lost(), lost(), lost());
    await submitIntent(request, "alice", "/api/top-ups", {}, "top-up:100");
    await submitIntent(request, "bob", "/api/top-ups", {}, "top-up:100");
    await submitIntent(request, "alice", "/api/top-ups", {}, "top-up:200");
    await submitIntent(request, "alice", "/api/top-ups", {}, "top-up:100");
    expect(paths).toEqual(["/api/top-ups", "/api/top-ups", "/api/top-ups", "/api/top-ups"]);
    expect(new Set(keys.slice(0, 3)).size).toBe(3);
    expect(keys[3]).toBe(keys[0]);
    expect(hasIntent("alice", "top-up:100")).toBe(true);
    expect(hasIntent("bob", "top-up:100")).toBe(true);
    expect(hasIntent("bob", "top-up:200")).toBe(false);
  });

  test("001 AC-12 | a key stored before a reload is used for the next submission", async () => {
    sessionStorage.setItem("shop-intent:alice:order-1", "11111111-2222-4333-8444-555555555555");
    expect(hasIntent("alice", "order-1")).toBe(true);
    const { request, keys } = scripted(reply(200));
    await submitIntent(request, "alice", "/api/orders/1/pay", {}, "order-1");
    expect(keys).toEqual(["11111111-2222-4333-8444-555555555555"]);
    expect(hasIntent("alice", "order-1")).toBe(false);
  });
});
