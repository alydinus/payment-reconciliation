// @vitest-environment jsdom
import { describe, expect, test } from "vitest";
import { json, useFakeServer } from "../../test/fakeServer";
import { send } from "./api";

const server = useFakeServer();

describe("api send", () => {
  test("004 FR-6 | a read is a GET with the shopper header and no body", async () => {
    server.on({ "GET /api/account": json(200, { username: "alice", balanceCents: 5 }) });
    const reply = await send("/api/account", "alice");
    expect(reply).toEqual({ ok: true, status: 200, data: { username: "alice", balanceCents: 5 } });
    const [request] = server.calls("GET /api/account");
    expect(request?.headers).toEqual({ "x-shop-user": "alice" });
    expect(request?.body).toBeUndefined();
  });

  test("004 FR-6 | a mutation is a POST with JSON, the shopper header and the Idempotency-Key", async () => {
    server.on({ "POST /api/top-ups": json(201, { id: "t1", status: "pending" }) });
    const reply = await send("/api/top-ups", "alice", { amountCents: 2550 }, "key-1");
    expect(reply).toEqual({ ok: true, status: 201, data: { id: "t1", status: "pending" } });
    const [request] = server.calls("POST /api/top-ups");
    expect(request?.headers).toEqual({
      "x-shop-user": "alice", "content-type": "application/json", "idempotency-key": "key-1",
    });
    expect(request?.body).toEqual({ amountCents: 2550 });
  });

  test("004 FR-6 | without a user or key those headers are left out", async () => {
    server.on({ "POST /login": json(200, { username: "alice" }) });
    await send("/login", null, { username: "alice", password: "p" });
    const [request] = server.calls("POST /login");
    expect(request?.headers).toEqual({ "content-type": "application/json" });
  });

  test("004 FR-6 | a 204 reply reads as an empty object", async () => {
    server.on({ "POST /logout": json(204) });
    expect(await send("/logout", null, {})).toEqual({ ok: true, status: 204, data: {} });
  });

  test("004 FR-6 | an error reply is not ok and keeps its status and error code", async () => {
    server.on({ "POST /api/orders/o1/pay": json(409, { status: "insufficient_funds", error: "insufficient_funds" }) });
    const reply = await send("/api/orders/o1/pay", "alice", {}, "k");
    expect(reply.ok).toBe(false);
    expect(reply.status).toBe(409);
    expect(reply.data.error).toBe("insufficient_funds");
  });
});
