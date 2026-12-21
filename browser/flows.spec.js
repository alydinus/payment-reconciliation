import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test, expect } from "@playwright/test";

const secrets = {
  shopper: process.env.SHOPPER_PASSWORD,
  other: process.env.OTHER_PASSWORD,
  admin: process.env.ADMIN_PASSWORD,
};

async function signIn(page, role) {
  if (!secrets[role]) throw new Error("Set the browser test credentials or use npm run test:compose.");
  await page.goto("/");
  await page.getByLabel("Username").fill(role);
  await page.getByLabel("Password").fill(secrets[role]);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#identity")).toHaveText("Signed in as " + role);
}

async function mockSession(playwright) {
  const context = await playwright.request.newContext({
    baseURL: process.env.OPERATOR_URL || "http://localhost:8081",
  });
  await expect.poll(async () => (await context.post("/login", {
    data: { username: "admin", password: secrets.admin },
  })).status()).toBe(204);
  return context;
}

async function mode(mock, value) {
  expect((await mock.post("/demo/mode", { data: { mode: value } })).ok()).toBe(true);
}

async function topUp(page, amount) {
  const created = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/top-ups");
  await page.getByLabel("Amount (USD)").fill(amount);
  await page.getByRole("button", { name: "Add funds" }).click();
  const response = await created;
  expect(response.ok()).toBe(true);
  const payment = await response.json();
  return payment.shopRef || payment.id;
}

async function finalize(mock, id, status, delivery) {
  expect((await mock.post("/demo/payments/" + id, { data: { status, delivery } })).ok()).toBe(true);
}

function paymentRow(page, id) {
  return page.locator("#top-ups").getByRole("row").filter({ hasText: id });
}

async function scan(admin, recovered) {
  const request = admin.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname === "/api/reconciliations");
  await admin.getByRole("button", { name: "Start reconciliation" }).click();
  const response = await request;
  expect(response.status()).toBe(202);
  const { id } = await response.json();
  const run = admin.locator("article").filter({ has: admin.getByRole("heading", { name: "completed · " + id }) });
  await expect(run).toContainText(recovered + " recovered");
  return run;
}

test("AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 | shopper and operator flows", async ({ page, browser, playwright }) => {
  await signIn(page, "shopper");
  const mock = await mockSession(playwright);
  const other = await browser.newPage();
  const admin = await browser.newPage();
  try {
    await mode(mock, "auto");
    await expect(page.locator("#balance")).toHaveText("$0.00");
    const shopper = page.request;
    const invalid = ["0", "-1", "abc", "10000.01", "1.001"];
    for (const value of invalid) {
      await page.getByLabel("Amount (USD)").fill(value);
      await page.getByRole("button", { name: "Add funds" }).click();
      await expect(page.locator("#top-up-feedback")).toContainText("Enter an amount");
    }
    expect((await (await shopper.get("/api/account")).json()).topUps ?? []).toEqual([]);

    const normal = await topUp(page, "100.00");
    await expect(paymentRow(page, normal)).toContainText("confirmed", { timeout: 9_000 });
    const visibleAt = Date.now();
    const records = await (await mock.get("/demo/payments")).json();
    const confirmation = records.payments.find((payment) => payment.shopRef === normal);
    expect(visibleAt - Date.parse(confirmation.updatedAt)).toBeLessThanOrEqual(2_000);
    await expect(page.locator("#balance")).toHaveText("$100.00");
    await expect(page.locator("#entries")).toContainText("notification");

    await mode(mock, "manual");
    const failed = await topUp(page, "10");
    await expect(paymentRow(page, failed)).toContainText("pending");
    await expect(page.locator("#balance")).toHaveText("$100.00");
    await finalize(mock, failed, "failed", "immediate");
    await expect(paymentRow(page, failed)).toContainText("failed");
    await expect(page.locator("#balance")).toHaveText("$100.00");
    expect((await shopper.get("/api/reconciliations")).status()).toBe(403);

    await signIn(other, "other");
    await expect(other.locator("#balance")).toHaveText("$0.00");
    await expect(other.locator("#top-ups")).not.toContainText(normal);
    const account = await (await shopper.get("/api/account")).json();
    expect(account.orders).toHaveLength(2);
    expect((await other.request.post("/api/orders/" + account.orders[0].id + "/pay", {
      data: {}, headers: { "Idempotency-Key": randomUUID() },
    })).status()).toBe(404);

    const orderTab = await browser.newPage();
    try {
      await signIn(orderTab, "shopper");
      const results = [page, orderTab].map((tab) =>
        tab.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/pay")));
      await Promise.all([page, orderTab].map((tab, index) => tab.locator("#orders").getByRole("row")
        .filter({ hasText: account.orders[index].id }).getByRole("button").click()));
      expect((await Promise.all(results)).map((response) => response.status()).sort()).toEqual([200, 409]);
      await expect(page.locator("#balance")).toHaveText("$20.00");
      await expect(page.locator("#attempts")).toContainText("insufficient funds");
    } finally {
      await orderTab.close();
    }

    const spent = await (await shopper.get("/api/account")).json();
    expect(spent.entries.filter((entry) => entry.source === "order")).toHaveLength(1);
    const paid = spent.orders.find((order) => order.status === "paid");
    const unpaid = spent.orders.find((order) => order.status === "unpaid");
    expect((await shopper.post("/api/orders/" + paid.id + "/pay", {
      data: {}, headers: { "Idempotency-Key": randomUUID() },
    })).status()).toBe(409);

    const refill = await topUp(page, "60");
    await finalize(mock, refill, "confirmed", "immediate");
    await expect(page.locator("#balance")).toHaveText("$80.00");
    const orderRow = page.locator("#orders").getByRole("row").filter({ hasText: unpaid.id });
    const payPath = "**/api/orders/" + unpaid.id + "/pay";
    let firstKey;
    await page.route(payPath, async (route) => {
      firstKey = (await route.request().allHeaders())["idempotency-key"];
      expect((await route.fetch()).status()).toBe(200);
      await route.abort();
    }, { times: 1 });
    await orderRow.getByRole("button", { name: "Pay $80.00" }).click();
    await expect(page.locator("#order-feedback")).toContainText("Submit the same request");
    await expect(page.locator("#balance")).toHaveText("$0.00");
    await page.reload();
    const retry = page.waitForResponse((response) =>
      response.request().method() === "POST" && response.url().endsWith("/pay"));
    await orderRow.getByRole("button", { name: "Retry payment request" }).click();
    const replay = await retry;
    expect(replay.status()).toBe(200);
    expect(await replay.request().headerValue("idempotency-key")).toBe(firstKey);
    await expect(page.locator("#order-feedback")).toHaveText("Order paid.");
    await expect(page.locator("#entries")).toContainText("+$60.00");
    await expect(page.locator("#entries").getByText("-$80.00", { exact: true })).toHaveCount(2);

    const withheld = await topUp(page, "25");
    await finalize(mock, withheld, "confirmed", "withheld");
    await expect(paymentRow(page, withheld)).toContainText("pending");
    await signIn(admin, "admin");
    const first = await scan(admin, 1);
    await expect(first).toContainText(withheld);
    await expect(first).not.toContainText(normal);
    await expect(first).toContainText("+$25.00");
    await expect(page.locator("#balance")).toHaveText("$25.00");
    await scan(admin, 0);
    await finalize(mock, withheld, "confirmed", "replay");
    await finalize(mock, withheld, "confirmed", "replay");
    const reconciled = await (await shopper.get("/api/account")).json();
    expect(reconciled.entries.filter((entry) => entry.topUpId === withheld)).toHaveLength(1);
    expect(reconciled.entries.find((entry) => entry.topUpId === withheld).source).toBe("reconciliation");
    expect(reconciled.entries.find((entry) => entry.topUpId === normal).source).toBe("notification");
    expect(reconciled.entries.reduce((sum, entry) => sum + entry.deltaCents, 0)).toBe(2500);
  } finally {
    await mock.dispose();
    await other.close();
    await admin.close();
  }
});

test("AC-3 | recovery after the shop restarts", async ({ page, browser, playwright }) => {
  const project = process.env.BROWSER_COMPOSE_PROJECT;
  test.skip(!project, "Run with npm run test:compose to exercise service restart.");
  const root = fileURLToPath(new URL("../", import.meta.url));
  const compose = (args, env = process.env) => {
    const result = spawnSync("docker", ["compose", "--env-file", ".env.example", "-p", project, ...args], {
      cwd: root, env, stdio: "inherit",
    });
    expect(result.status).toBe(0);
  };
  await signIn(page, "shopper");
  const mock = await mockSession(playwright);
  const admin = await browser.newPage();
  try {
    await mode(mock, "manual");
    const payment = await topUp(page, "7");
    const previousBalance = (await (await page.request.get("/api/account")).json()).balanceCents;
    compose(["stop", "shop"]);
    await finalize(mock, payment, "confirmed", "dropped");
    const restartAt = Date.now();
    compose(["up", "-d", "--no-build", "shop"], { ...process.env, SCHEDULER_DISABLED: "false" });
    await expect(paymentRow(page, payment)).toContainText("confirmed", { timeout: 60_000 });
    expect(Date.now() - restartAt).toBeLessThanOrEqual(60_000);
    const account = await (await page.request.get("/api/account")).json();
    expect(account.balanceCents).toBe(previousBalance + 700);
    await signIn(admin, "admin");
    const recovered = admin.locator("article").filter({ hasText: payment });
    await expect(recovered).toHaveCount(1);
    const row = recovered.getByRole("row").filter({ hasText: payment });
    await expect(row).toContainText("+$7.00");
    await expect(row).toContainText(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC/);
  } finally {
    await mock.dispose();
    await admin.close();
  }
});

test("AC-9 | changing accounts in one tab invalidates a stale tab action", async ({ page, context }) => {
  await signIn(page, "shopper");
  await expect(page.locator("#balance")).not.toBeEmpty();
  await page.route("**/api/account", (route) => route.abort());
  const newTab = await context.newPage();
  await signIn(newTab, "other");
  const before = await (await newTab.request.get("/api/account")).json();

  const attempted = page.waitForResponse((response) =>
    response.request().method() === "POST" && response.url().endsWith("/api/top-ups"));
  await page.getByLabel("Amount (USD)").fill("12");
  await page.getByRole("button", { name: "Add funds" }).click();
  const response = await attempted;
  expect(response.status()).toBe(403);
  expect(await response.request().headerValue("x-shop-user")).toBe("shopper");
  await expect(page.locator("#login-feedback")).toHaveText("Your session changed. Sign in to continue.");
  await expect(page.locator("#account")).toBeHidden();
  await expect(page.locator("#balance")).toBeEmpty();

  const after = await (await newTab.request.get("/api/account")).json();
  expect(after.balanceCents).toBe(before.balanceCents);
  expect(after.topUps).toEqual(before.topUps);
  const shopperLogin = await newTab.request.post("/login", { data: { username: "shopper", password: secrets.shopper } });
  expect(shopperLogin.ok()).toBe(true);
  const shopper = await (await newTab.request.get("/api/account")).json();
  expect(shopper.topUps ?? []).not.toContainEqual(expect.objectContaining({ amountCents: 1200 }));
});

test("AC-12 | a lost top-up response remains replayable after signing in again", async ({ page, context }) => {
  const value = "13.51";
  await signIn(page, "other");
  await expect(page.locator("#balance")).not.toBeEmpty();
  let firstKey;
  let firstReference;
  await page.route("**/api/top-ups", async (route) => {
    firstKey = await route.request().headerValue("idempotency-key");
    const committed = await route.fetch();
    expect(committed.status()).toBe(201);
    firstReference = (await committed.json()).shopRef;
    await route.abort();
  }, { times: 1 });
  const submit = async () => {
    await page.getByLabel("Amount (USD)").fill(value);
    await page.getByRole("button", { name: "Add funds" }).click();
  };
  const topUpResponse = () => page.waitForResponse((response) =>
    response.request().method() === "POST" && response.url().endsWith("/api/top-ups"));
  await submit();
  await expect(page.locator("#top-up-feedback")).toContainText("Submit the same request");

  await page.route("**/api/account", (route) => route.abort());
  const sibling = await context.newPage();
  await signIn(sibling, "shopper");
  const denied = topUpResponse();
  await submit();
  expect((await denied).status()).toBe(403);
  await expect(page.locator("#login-feedback")).toContainText("Sign in to continue");

  await page.unroute("**/api/account");
  await signIn(page, "other");
  const retried = topUpResponse();
  await submit();
  const replay = await retried;
  expect(await replay.request().headerValue("idempotency-key")).toBe(firstKey);
  expect(replay.status()).toBe(200);
  expect((await replay.json()).shopRef).toBe(firstReference);
  const account = await (await page.request.get("/api/account")).json();
  expect(account.topUps.filter((payment) => payment.amountCents === 1351)).toHaveLength(1);
});
