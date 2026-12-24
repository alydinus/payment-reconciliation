import { createHmac, randomUUID } from "node:crypto";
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
  await page.goto("/sign-in");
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

/**
 * Warms both freshly started services before the first test, whose 2-second
 * notification-visibility check would otherwise also time cold JVM code paths.
 * It writes nothing any test reads: it signs the shopper in and out, lets the page
 * poll /api/account, reads the operator's records, and sends a signed notification
 * that the shop parses in full and then rejects (400) before any database work.
 */
async function warmUp(browser, playwright) {
  const page = await browser.newPage({ baseURL: process.env.SHOP_URL || "http://localhost:8080" });
  const mock = await mockSession(playwright);
  try {
    for (let round = 0; round < 2; round++) {
      await signIn(page, "shopper");
      for (let poll = 0; poll < 3; poll++) {
        await page.waitForResponse((response) => new URL(response.url()).pathname === "/api/account");
      }
      await page.getByRole("button", { name: "Sign out" }).click();
      await expect(page.locator("#account")).toBeHidden();
      await mock.get("/demo/payments");
    }
    const secret = process.env.WEBHOOK_SECRET;
    if (secret) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const body = JSON.stringify({
          eventId: "warm-up", shopRef: randomUUID(), shopperRef: randomUUID(), paymentId: randomUUID(),
          amountCents: 100, currency: "USD", status: "confirmed", updatedAt: new Date().toISOString(),
          sequence: 1, createdAt: new Date().toISOString(), delivery: "immediate",
        });
        const sentAt = String(Math.floor(Date.now() / 1000));
        await page.request.post("/webhooks/operator", {
          data: Buffer.from(body),
          headers: {
            "Content-Type": "application/json",
            "X-Timestamp": sentAt,
            "X-Signature": createHmac("sha256", secret).update(sentAt + "." + body).digest("hex"),
          },
        });
      }
    }
  } finally {
    await mock.dispose();
    await page.close();
  }
}

test.beforeAll(async ({ browser, playwright }) => {
  await warmUp(browser, playwright);
});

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
    // Checks every animation frame, so the time below measures the page and not the assertion's retry interval.
    await page.waitForFunction((id) => [...document.querySelectorAll("#top-ups tr")]
      .some((row) => row.textContent.includes(id) && row.textContent.includes("confirmed")), normal, { polling: "raf", timeout: 9_000 });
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

test("AC-14 | the operator sees a contradictory notification", async ({ page, browser, playwright }) => {
  const secret = process.env.WEBHOOK_SECRET;
  test.skip(!secret, "Run with npm run test:compose to sign a notification.");
  await signIn(page, "other");
  const mock = await mockSession(playwright);
  const admin = await browser.newPage();
  try {
    await mode(mock, "manual");
    const id = await topUp(page, "9");
    await finalize(mock, id, "confirmed", "immediate");
    await expect(paymentRow(page, id)).toContainText("confirmed");
    const { payments } = await (await mock.get("/demo/payments")).json();
    const { shopRef, shopperRef, amountCents, currency, paymentId, updatedAt } = payments.find((payment) => payment.shopRef === id);
    const body = JSON.stringify({
      shopRef, shopperRef, amountCents, currency, paymentId, updatedAt, status: "failed", eventId: randomUUID(),
    });
    const sentAt = String(Math.floor(Date.now() / 1000));
    const reply = await page.request.post("/webhooks/operator", {
      data: Buffer.from(body),
      headers: {
        "Content-Type": "application/json",
        "X-Timestamp": sentAt,
        "X-Signature": createHmac("sha256", secret).update(sentAt + "." + body).digest("hex"),
      },
    });
    expect(reply.status()).toBe(409);
    await signIn(admin, "admin");
    const issue = admin.locator("#notification-issues").getByRole("row").filter({ hasText: id });
    await expect(issue).toContainText("terminal conflict");
    await expect(issue).toContainText(paymentId);
    await expect(paymentRow(page, id)).toContainText("confirmed");
  } finally {
    await mock.dispose();
    await admin.close();
  }
});

test("FR-5 and FR-6 | a phone shows every table without sideways scrolling", async ({ page, browser }) => {
  const phone = { width: 375, height: 812 };
  await page.setViewportSize(phone);
  await signIn(page, "other");
  await topUp(page, "3");
  const order = page.locator("#orders").getByRole("row").filter({ hasText: "$80.00" });
  // A refresh can replace the button between finding and measuring it.
  await expect(async () => {
    const pay = await order.getByRole("button", { name: "Pay $80.00" }).boundingBox();
    expect(pay).not.toBeNull();
    expect(pay.x).toBeGreaterThanOrEqual(0);
    expect(pay.x + pay.width).toBeLessThanOrEqual(phone.width);
  }).toPass({ timeout: 5_000 });
  await order.getByRole("button", { name: "Pay $80.00" }).click();
  await expect(page.locator("#attempts").getByRole("row").filter({ hasText: "insufficient funds" }).first()).toBeVisible();

  const admin = await browser.newPage({ viewport: phone });
  try {
    await signIn(admin, "admin");
    await expect(admin.locator("#runs article").filter({ hasText: "1 recovered" }).first()).toBeVisible();
    for (const view of [page, admin]) {
      const overflowing = await view.locator("html, .table-wrap").evaluateAll((nodes) =>
        nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.id || node.tagName));
      expect(overflowing).toEqual([]);
    }
  } finally {
    await admin.close();
  }
});

test("FR-5 and FR-6 | feedback stays current, focus survives refreshes and the shopper can sign out", async ({ page, playwright }) => {
  await signIn(page, "other");
  const mock = await mockSession(playwright);
  try {
    await mode(mock, "manual");
    const id = await topUp(page, "4");
    await expect(page.locator("#top-up-feedback")).toHaveText("Top-up of $4.00 is pending.");
    const reference = paymentRow(page, id).locator(".id");
    await expect(reference).toHaveAttribute("title", id);
    await expect.poll(async () => (await reference.boundingBox())?.width).toBeLessThan(150);

    const pay = page.locator("#orders").getByRole("button", { name: "Pay $80.00" });
    await pay.focus();
    await finalize(mock, id, "confirmed", "immediate");
    await expect(page.locator("#top-up-feedback")).toHaveText("Top-up of $4.00 is confirmed.");
    await expect(pay).toBeFocused();

    const { balanceCents } = await (await page.request.get("/api/account")).json();
    const missing = ((8000 - balanceCents) / 100).toFixed(2);
    await page.keyboard.press("Enter");
    await expect(page.locator("#order-feedback")).toHaveText("Insufficient funds. Add $" + missing + " to pay for this order.");
    await expect(pay).toBeFocused();

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.locator("#account")).toBeHidden();
    await expect(page.locator("#balance")).toBeEmpty();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeHidden();
    await page.reload();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    expect((await page.request.get("/api/account")).status()).toBe(401);
  } finally {
    await mock.dispose();
  }
});

test("FR-7 | operator controls show the current mode and offer valid actions", async ({ page, browser, playwright }) => {
  await signIn(page, "other");
  const mock = await mockSession(playwright);
  const controls = await browser.newPage();
  try {
    await mode(mock, "manual");
    const id = await topUp(page, "2");
    await controls.goto((process.env.OPERATOR_URL || "http://localhost:8081") + "/demo");
    await controls.getByLabel("Password").fill(secrets.admin);
    await controls.getByRole("button", { name: "Sign in" }).click();
    await expect(controls.getByLabel("Mode")).toHaveValue("manual");

    const status = controls.getByLabel("Status");
    const delivery = controls.getByLabel("Delivery");
    const apply = controls.getByRole("button", { name: "Apply" });
    const feedback = controls.locator("#feedback");
    await controls.getByRole("button", { name: id }).click();
    await expect(status).toHaveValue("confirmed");
    await expect(delivery).toHaveValue("immediate");
    await apply.click();
    await expect(feedback).toHaveText("Payment updated.");
    await expect(paymentRow(page, id)).toContainText("confirmed");

    await controls.getByRole("button", { name: id }).click();
    await expect(delivery).toHaveValue("replay");
    await expect(status).toBeDisabled();
    await apply.click();
    await expect(feedback).toHaveText("Payment updated.");

    await delivery.selectOption("immediate");
    await status.selectOption("failed");
    await apply.click();
    await expect(feedback).toHaveText("The payment's current state does not allow this change.");
  } finally {
    await mock.dispose();
    await controls.close();
  }
});
