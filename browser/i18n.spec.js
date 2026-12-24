import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";

/*
 * Spec 003 localization checks, in Russian. This file runs after flows.spec.js and before
 * storefront.spec.js (alphabetical order, one worker), on the same Compose database.
 * Its writes stay out of the way of storefront.spec.js: it tops up only as "shopper", never
 * pays a real order (the Pay button checks use an unpaid order added in the browser only),
 * resolves only payments of its own top-ups and restores the operator mode it changes.
 *
 * playwright.config.js saves English for both origins. The Russian tests clear that, and use an
 * English browser language, so they prove Russian is the default whatever the browser says.
 * The probe at the end keeps the config state and proves that pin reaches every page kind.
 */

const secrets = {
  shopper: process.env.SHOPPER_PASSWORD,
  other: process.env.OTHER_PASSWORD,
  admin: process.env.ADMIN_PASSWORD,
};
const operatorUrl = process.env.OPERATOR_URL || "http://localhost:8081";
const phone = { width: 375, height: 800 };
const SEED_ORDERS = new Set([1, 2, 3].map((n) => "00000000-0000-4000-8000-00000000000" + n));
const money = (lang) => new Intl.NumberFormat(lang === "ru" ? "ru-RU" : "en-US", { style: "currency", currency: "USD" });
const rub = (cents) => money("ru").format(cents / 100);
const usd = (cents) => money("en").format(cents / 100);
const wholeRu = (dollars) => new Intl.NumberFormat("ru-RU", {
  style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 0,
}).format(dollars);
const AMOUNT_INVALID_RU = "Введите сумму от " + rub(1) + " до " + rub(1_000_000) + ", не больше двух знаков после запятой.";

const switcher = (page) => page.getByRole("group", { name: "Язык" });
const langButton = (page, name) => page.locator(".lang-switch").getByRole("button", { name, exact: true });

async function signInRu(page, role) {
  if (!secrets[role]) throw new Error("Set the browser test credentials or use npm run test:compose.");
  await page.goto("/sign-in");
  await page.getByLabel("Имя пользователя").fill(role);
  await page.getByLabel("Пароль").fill(secrets[role]);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.locator("#identity")).toHaveText("Вы вошли как " + role);
}

async function signInOperatorRu(page) {
  if (!secrets.admin) throw new Error("Set the browser test credentials or use npm run test:compose.");
  await page.goto(operatorUrl + "/demo");
  await page.getByLabel("Пароль").fill(secrets.admin);
  await page.getByRole("button", { name: "Войти" }).click();
  await expect(page.locator("#controls")).toBeVisible();
}

async function mockSession(playwright) {
  const context = await playwright.request.newContext({ baseURL: operatorUrl });
  await expect.poll(async () => (await context.post("/login", {
    data: { username: "admin", password: secrets.admin },
  })).status()).toBe(204);
  return context;
}

async function currentMode(mock) {
  const reply = await mock.get("/demo/payments");
  expect(reply.ok()).toBe(true);
  return (await reply.json()).mode;
}

async function mode(mock, value) {
  expect((await mock.post("/demo/mode", { data: { mode: value } })).ok()).toBe(true);
}

async function finalize(mock, id, status, delivery) {
  expect((await mock.post("/demo/payments/" + id, { data: { status, delivery } })).ok()).toBe(true);
}

const isTopUpPost = (request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/top-ups";

/** Starts a top-up through the Russian form. Returns its reference and the JSON body sent. */
async function topUpRu(page, amount) {
  const created = page.waitForResponse((response) => isTopUpPost(response.request()));
  await page.getByLabel("Сумма (USD)").fill(amount);
  await page.getByRole("button", { name: "Пополнить" }).click();
  const response = await created;
  expect(response.ok()).toBe(true);
  const payment = await response.json();
  return { id: payment.shopRef || payment.id, body: response.request().postDataJSON() };
}

function paymentRow(page, id) {
  return page.locator("#top-ups").getByRole("row").filter({ hasText: id });
}

/**
 * Serves the real /api/account reply with edit applied to its JSON, until the returned
 * function is awaited. The request still reaches the shop, and nothing is written.
 */
async function routeAccount(page, edit) {
  // A poll can still be inside route.fetch() when the test unroutes. Removing the handler
  // then lets its late fulfill fail with "Route is already handled!", so stopping first
  // sends new polls straight to the network and waits for the ones already in flight.
  const inFlight = new Set();
  let stopped = false;
  const serve = async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    return route.fulfill({ response, json: edit(await response.json()) });
  };
  const handler = (route) => {
    if (stopped) return route.fallback();
    const call = serve(route);
    inFlight.add(call);
    return call.finally(() => inFlight.delete(call));
  };
  await page.route("**/api/account", handler);
  return async () => {
    stopped = true;
    await Promise.allSettled([...inFlight]);
    await page.unroute("**/api/account", handler);
  };
}

/** Adds an unpaid order that exists in this browser only, so a Pay button is always there. */
async function withFakeOrder(page) {
  const order = { id: randomUUID(), amountCents: 8000, status: "unpaid", createdAt: new Date().toISOString() };
  expect(SEED_ORDERS.has(order.id)).toBe(false);
  const unroute = await routeAccount(page, (account) => ({ ...account, orders: [...account.orders, order] }));
  return { order, unroute };
}

function recordRequests(page) {
  const requests = [];
  page.on("request", (request) => requests.push(request));
  return requests;
}

/** Same origin only, and one script plus one stylesheet as the static assets. */
function expectOwnAssets(requests, origin) {
  expect(requests.length).toBeGreaterThan(0);
  const foreign = requests.map((request) => request.url()).filter((url) => new URL(url).origin !== origin);
  expect(foreign).toEqual([]);
  const paths = requests.map((request) => new URL(request.url()).pathname);
  expect(paths.filter((path) => path.endsWith(".js"))).toHaveLength(1);
  expect(paths.filter((path) => path.endsWith(".css"))).toHaveLength(1);
  const others = requests
    .filter((request) => !["document", "script", "stylesheet", "fetch", "xhr"].includes(request.resourceType()))
    .map((request) => request.resourceType() + " " + request.url());
  expect(others).toEqual([]);
}

/** Elements reaching past the right edge, ignoring tables that scroll inside their own box. */
async function overflowingElements(page) {
  return page.evaluate(() => {
    const limit = window.innerWidth + 1;
    return [...document.querySelectorAll("body *")]
      .filter((node) => !node.closest(".table-wrap, #records"))
      .filter((node) => node.getBoundingClientRect().right > limit)
      .map((node) => node.tagName.toLowerCase() + (node.id ? "#" + node.id : "") +
        (typeof node.className === "string" && node.className ? "." + node.className.split(" ").join(".") : ""));
  });
}

async function expectNoOverflow(page) {
  const sizes = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth,
  }));
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.client);
  expect(await overflowingElements(page)).toEqual([]);
  const tables = await page.locator("html, .table-wrap").evaluateAll((nodes) =>
    nodes.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.id || node.tagName));
  expect(tables).toEqual([]);
}

async function expectRussianShop(page) {
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page).toHaveTitle("Northwire · Электроника");
  await expect(langButton(page, "RU")).toHaveAttribute("aria-pressed", "true");
  await expect(langButton(page, "EN")).toHaveAttribute("aria-pressed", "false");
}

async function expectEnglishShop(page) {
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page).toHaveTitle("Northwire · Electronics");
  await expect(langButton(page, "EN")).toHaveAttribute("aria-pressed", "true");
  await expect(langButton(page, "RU")).toHaveAttribute("aria-pressed", "false");
}

/** The sign-in part of expectEnglishShop: the form lives on /sign-in. */
async function expectEnglishSignIn(page) {
  await expect.poll(() => new URL(page.url()).pathname).toBe("/sign-in");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.locator("#signin-title")).toHaveText("Your Northwire account");
}

/** The row count and the IDs in each account table, and the balance digits (its cents). */
function accountSnapshot(page) {
  return page.evaluate(() => {
    const tables = {};
    for (const id of ["orders", "top-ups", "attempts", "entries"]) {
      tables[id] = [...document.querySelectorAll("#" + id + " tbody tr")]
        .map((row) => [...row.querySelectorAll(".id")].map((node) => node.title).join(" "));
    }
    return { tables, balanceCents: document.querySelector("#balance").textContent.replace(/\D/g, "") };
  });
}

/** Presses Tab until the element matching selector has the focus. */
async function tabTo(page, selector, limit = 25) {
  for (let index = 0; index < limit; index++) {
    await page.keyboard.press("Tab");
    if (await page.evaluate((match) => document.activeElement?.matches(match) ?? false, selector)) return;
  }
  throw new Error("Tab never reached " + selector);
}

async function expectFocusRing(page, selector) {
  const focus = await page.evaluate((match) => {
    const element = document.activeElement;
    return {
      matches: element?.matches(match) ?? false,
      visible: element?.matches(":focus-visible") ?? false,
      outline: element ? getComputedStyle(element).outlineStyle : "none",
    };
  }, selector);
  expect(focus.matches, selector).toBe(true);
  expect(focus.visible, selector).toBe(true);
  expect(focus.outline, selector).not.toBe("none");
}

test.describe("Russian by default", () => {
  test.use({ storageState: { cookies: [], origins: [] }, locale: "en-US" });

  test("003 AC-1 | with no saved choice and an English browser, the shop and the operator page are Russian", async ({ page, browser }) => {
    await page.goto("/");
    expect(await page.evaluate(() => navigator.language)).toBe("en-US");
    await expectRussianShop(page);
    await expect(switcher(page)).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Поиск товаров" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Категории" }).getByRole("button", { name: "Все", exact: true }))
      .toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#catalog-title")).toHaveText("Каталог");
    await page.goto("/sign-in");
    await expect(page.locator("#signin-title")).toHaveText("Ваш аккаунт Northwire");
    await expect(page.getByRole("button", { name: "Войти" })).toBeVisible();

    const operator = await browser.newPage();
    try {
      await operator.goto(operatorUrl + "/demo");
      await expect(operator.locator("html")).toHaveAttribute("lang", "ru");
      await expect(operator).toHaveTitle("Песочница Ledgerline · Платежи");
      await expect(operator.getByRole("heading", { level: 1 })).toHaveText("Платежи песочницы");
      await expect(operator.getByRole("heading", { name: "Вход в песочницу" })).toBeVisible();
      await expect(operator.getByRole("button", { name: "Войти" })).toBeVisible();
      await expect(switcher(operator)).toBeVisible();
      await expect(langButton(operator, "RU")).toHaveAttribute("aria-pressed", "true");
      await expect(langButton(operator, "EN")).toHaveAttribute("aria-pressed", "false");
    } finally {
      await operator.close();
    }
  });

  test("003 AC-2 | EN switches at once without a request, survives a reload and a new tab, and RU switches back", async ({ page, context }) => {
    await page.goto("/");
    await expectRussianShop(page);
    await page.waitForLoadState("networkidle");

    const requests = recordRequests(page);
    await langButton(page, "EN").click();
    await expectEnglishShop(page);
    await page.waitForTimeout(1_000);
    expect(requests.map((request) => request.method() + " " + request.url())).toEqual([]);

    await page.reload();
    await expectEnglishShop(page);
    await page.goto("/sign-in");
    await expectEnglishSignIn(page);

    const tab = await context.newPage();
    try {
      await tab.goto("/");
      await expectEnglishShop(tab);
      await tab.goto("/sign-in");
      await expectEnglishSignIn(tab);
    } finally {
      await tab.close();
    }

    await langButton(page, "RU").click();
    await expectRussianShop(page);
    await expect(page.getByRole("button", { name: "Войти" })).toBeVisible();
    await page.reload();
    await expectRussianShop(page);
  });

  test("003 AC-3 | an unknown saved value or throwing storage shows Russian and the page stays usable", async ({ browser }) => {
    const setups = {
      "unknown value": () => window.localStorage.setItem("ui-lang", "xx"),
      "throwing storage": () => Object.defineProperty(window, "localStorage", {
        configurable: true,
        get() { throw new DOMException("Storage is blocked", "SecurityError"); },
      }),
    };
    for (const [name, setup] of Object.entries(setups)) {
      await test.step(name, async () => {
        const page = await browser.newPage();
        try {
          await page.addInitScript(setup);
          await page.goto("/");
          await expectRussianShop(page);
          const products = page.locator("li.product");
          await expect(products).toHaveCount(10);
          await page.getByRole("searchbox", { name: "Поиск товаров" }).fill("лампа");
          await expect(products).toHaveCount(1);
          await expect(products.locator("h3")).toHaveText("Настольная лампа Lumen");
          await expect(page.locator(".catalog-count")).toHaveText("1 товар");
          // The switcher still works for this view even if the choice cannot be saved.
          await langButton(page, "EN").click();
          await expect(page.locator("html")).toHaveAttribute("lang", "en");
          // The header link opens the sign-in view without a reload, so the unsaved choice holds.
          await page.locator("#header-sign-in").click();
          await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
        } finally {
          await page.close();
        }
      });
    }
  });

  test("003 AC-5 and AC-6 | a shopper's account in Russian, a comma amount, and a switch that keeps data and focus", async ({ page, playwright }) => {
    const mock = await mockSession(playwright);
    const original = await currentMode(mock);
    const { order, unroute } = await withFakeOrder(page);
    try {
      await mode(mock, "manual");
      await signInRu(page, "shopper");
      await expect(page.locator("#orders-title")).toHaveText("Ваши заказы");
      await expect(page.locator("#orders th")).toHaveText(["Товар", "ID заказа", "Цена", "Статус", "Создано", "Оплата"]);
      await expect(page.locator('#orders td[data-label="Цена"]').first()).toBeVisible();
      const fakeRow = page.locator("#orders").getByRole("row").filter({ hasText: order.id });
      await expect(fakeRow.locator(".status")).toHaveText("не оплачен");
      for (const status of await page.locator("#orders .status").allTextContents()) {
        expect(["не оплачен", "оплачен"]).toContain(status);
      }

      const topUps = [];
      page.on("request", (request) => {
        if (isTopUpPost(request)) topUps.push(request.url());
      });
      const amount = page.getByLabel("Сумма (USD)");
      await expect(page.locator("#top-up button.quick")).toHaveText([wholeRu(25), wholeRu(50), wholeRu(100)]);
      await page.locator("#top-up button.quick").first().click();
      await expect(amount).toHaveValue("25,00");
      // A reload before each value clears the feedback, so each one shows the message on its own.
      for (const value of ["0,001", "10000,01"]) {
        await page.reload();
        await expect(page.locator("#identity")).toHaveText("Вы вошли как shopper");
        await expect(amount).toHaveValue("");
        await expect(page.locator("#top-up-feedback")).not.toHaveText(AMOUNT_INVALID_RU);
        await amount.fill(value);
        await page.getByRole("button", { name: "Пополнить" }).click();
        await expect(page.locator("#top-up-feedback"), value).toHaveText(AMOUNT_INVALID_RU);
      }
      // The invalid-amount message is set on the path that returns before any request, so it proves none was sent.
      expect(topUps).toEqual([]);

      const { id, body } = await topUpRu(page, "12,50");
      expect(body).toEqual({ amountCents: 1250 });
      await expect(page.locator("#top-up-feedback")).toHaveText("Пополнение на " + rub(1250) + ": в обработке.");
      await expect(paymentRow(page, id).locator(".status")).toHaveText("в обработке");
      await expect(page.locator("#top-ups th")).toHaveText(["ID пополнения", "Сумма", "Статус", "Создано"]);
      await finalize(mock, id, "confirmed", "immediate");
      await expect(paymentRow(page, id).locator(".status")).toHaveText("подтверждено");
      await expect(page.locator("#top-up-feedback")).toHaveText("Пополнение на " + rub(1250) + ": подтверждено.");
      await expect(page.locator("#entries")).toContainText("уведомление");
      await expect(page.locator("#entries th").first()).toHaveText("ID записи");

      await expect(async () => {
        const { balanceCents } = await (await page.request.get("/api/account")).json();
        expect(await page.locator("#balance").textContent()).toBe(rub(balanceCents));
        expect(await page.locator("#wallet-chip .wallet-chip-amount").textContent()).toBe(rub(balanceCents));
      }).toPass({ timeout: 5_000 });

      // A pay request for an order the server does not know: localized feedback, nothing written.
      const pay = fakeRow.getByRole("button", { name: "Оплатить " + rub(8000) });
      const payReply = page.waitForResponse((response) =>
        response.request().method() === "POST" && response.url().endsWith("/api/orders/" + order.id + "/pay"));
      await pay.click();
      expect((await payReply).status()).toBe(404);
      await expect(page.locator("#order-feedback")).toHaveText("Заказ не найден.");

      const handle = await pay.elementHandle();
      await page.keyboard.press("Shift");
      await handle.focus();
      expect(await handle.evaluate((node) => node === document.activeElement)).toBe(true);
      const ru = await accountSnapshot(page);
      expect(ru.tables.orders).toContain(order.id);
      // A click in script, so the switch itself does not move the focus. From here on the only
      // requests allowed are the page's own polling: the switch must not send or write anything.
      const afterSwitch = recordRequests(page);
      // Unsent form input stays across the switch (FR-2); the request check below proves filling sent nothing.
      await amount.fill("12,50");
      await handle.focus();
      expect(await handle.evaluate((node) => node === document.activeElement)).toBe(true);
      await page.evaluate(() => document.querySelector('.lang-switch button[lang="en"]').click());
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.locator("#identity")).toHaveText("Signed in as shopper");
      await expect(page.locator("#order-feedback")).toHaveText("Order not found.");
      await expect(page.locator("#top-up-feedback")).toHaveText("Top-up of " + usd(1250) + " is confirmed.");
      await expect(page.locator("#orders th").first()).toHaveText("Item");
      await expect(page.getByLabel("Amount (USD)")).toHaveValue("12,50");
      await expect(fakeRow.getByRole("button", { name: "Pay " + usd(8000) })).toBeVisible();
      // The shop polls the account every 1 s (App.tsx), so 2 s covers two polls: over them the
      // button stays the same node, still focused, now in English.
      await page.waitForTimeout(2_000);
      expect(await handle.evaluate((node) => ({
        connected: node.isConnected, focused: node === document.activeElement, text: node.textContent,
      }))).toEqual({ connected: true, focused: true, text: "Pay " + usd(8000) });
      const en = await accountSnapshot(page);
      expect(en).toEqual(ru);
      await expect(async () => {
        const { balanceCents } = await (await page.request.get("/api/account")).json();
        expect(await page.locator("#balance").textContent()).toBe(usd(balanceCents));
      }).toPass({ timeout: 5_000 });
      // page.request calls above do not appear here: they are not made by the page.
      const polling = ["/api/account", "/api/reconciliations"];
      expect(afterSwitch.filter((request) => request.method() !== "GET" ||
        !polling.includes(new URL(request.url()).pathname)).map((request) => request.method() + " " + request.url()))
        .toEqual([]);
    } finally {
      await unroute();
      await mode(mock, original);
      await mock.dispose();
    }
  });

  test("003 AC-7 | the Russian catalog matches Russian types, keeps a category across a switch and uses plural forms", async ({ page }) => {
    await page.goto("/");
    await expectRussianShop(page);
    const products = page.locator("li.product");
    const count = page.locator(".catalog-count");
    await expect(products).toHaveCount(10);
    await expect(count).toHaveText("10 товаров");

    const search = page.getByRole("searchbox", { name: "Поиск товаров" });
    await search.fill("наушники");
    await expect(products).toHaveCount(2);
    for (const name of await products.locator("h3").allTextContents()) expect(name.toLowerCase()).toContain("наушники");
    await expect(count).toHaveText("2 товара");
    // An English type is not the displayed name in Russian, so it matches nothing.
    await search.fill("headphones");
    await expect(products).toHaveCount(0);
    await expect(page.locator(".empty-state")).toContainText("Ничего не найдено по запросу «headphones»");
    await search.fill("Arc");
    await expect(products).toHaveCount(1);
    await expect(count).toHaveText("1 товар");
    await search.fill("");

    const categories = page.getByRole("navigation", { name: "Категории" });
    const audio = categories.getByRole("button", { name: "Аудио", exact: true });
    await audio.click();
    await expect(audio).toHaveAttribute("aria-pressed", "true");
    await expect(products).toHaveCount(2);
    await expect(count).toHaveText("2 товара в категории «Аудио»");
    expect(new Set(await products.locator(".product-category").allTextContents())).toEqual(new Set(["Аудио"]));
    await categories.getByRole("button", { name: "Аксессуары", exact: true }).click();
    await expect(count).toHaveText("4 товара в категории «Аксессуары»");
    await audio.click();
    // A saved wishlist item must stay saved across the switch (FR-2).
    const wish = products.first().locator("button.wish");
    await expect(wish).toHaveAttribute("aria-pressed", "false");
    await wish.click();
    await expect(wish).toHaveAttribute("aria-pressed", "true");

    await langButton(page, "EN").click();
    const englishCategories = page.getByRole("navigation", { name: "Categories" });
    const english = englishCategories.getByRole("button", { name: "Audio", exact: true });
    await expect(english).toHaveAttribute("aria-pressed", "true");
    await expect(products).toHaveCount(2);
    await expect(count).toHaveText("2 products in Audio");
    await expect(products.locator(".product-category").first()).toHaveText("Audio");
    await expect(wish).toHaveAttribute("aria-pressed", "true");

    // The search text stays across a switch, and the count follows it in the new language (FR-2).
    await englishCategories.getByRole("button", { name: "All", exact: true }).click();
    await langButton(page, "RU").click();
    await expectRussianShop(page);
    await search.fill("Arc");
    await expect(products).toHaveCount(1);
    await expect(count).toHaveText("1 товар");
    await langButton(page, "EN").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("searchbox", { name: "Search products" })).toHaveValue("Arc");
    await expect(products).toHaveCount(1);
    await expect(count).toHaveText("1 product");
  });

  test("003 AC-8 | reconciliation and the operator page in Russian send the same values to the server", async ({ page, browser, playwright }) => {
    const mock = await mockSession(playwright);
    const original = await currentMode(mock);
    const operator = await browser.newPage();
    const admin = await browser.newPage();
    try {
      await mode(mock, "manual");
      await signInRu(page, "shopper");
      const { id } = await topUpRu(page, "3,25");
      await expect(paymentRow(page, id).locator(".status")).toHaveText("в обработке");

      await signInOperatorRu(operator);
      // The switcher stays for a signed-in operator (FR-2).
      await expect(switcher(operator)).toBeVisible();
      await expect(langButton(operator, "RU")).toHaveAttribute("aria-pressed", "true");
      await expect(operator.locator(".kpi dt")).toHaveText(["Все платежи", "Ожидают", "Подтверждены", "Отклонены"]);
      await expect(operator.locator("#records th")).toHaveText([
        "Номер в магазине", "ID платежа", "Сумма", "Статус", "Доставка", "Обновлено (UTC)",
      ]);
      const modeSelect = operator.getByLabel("Режим");
      await expect(modeSelect).toHaveValue("manual");
      await expect(modeSelect.locator("option")).toHaveText(["авто", "ручной"]);
      const record = operator.locator("#records tbody tr").filter({ hasText: id });
      await expect(record.locator(".pill")).toHaveText("ожидает");
      await expect(record.locator(".usd")).toHaveText(rub(325));

      // Resolve this test's own top-up, chosen from its record.
      await operator.getByRole("button", { name: id, exact: true }).click();
      const status = operator.getByLabel("Статус");
      const delivery = operator.getByLabel("Доставка");
      await expect(status).toHaveValue("confirmed");
      await expect(delivery).toHaveValue("immediate");
      await expect(status.locator("option")).toHaveText(["подтверждён", "отклонён"]);
      await expect(delivery.locator("option")).toHaveText(["сразу", "задержано", "потеряно", "повтор"]);
      const decided = operator.waitForRequest((request) => request.method() === "POST" &&
        new URL(request.url()).pathname === "/demo/payments/" + id);
      await operator.getByRole("button", { name: "Применить" }).click();
      expect((await decided).postDataJSON()).toEqual({ status: "confirmed", delivery: "immediate" });
      await expect(operator.locator("#feedback")).toHaveText("Платёж обновлён.");
      await expect(record.locator(".pill")).toHaveText("подтверждён");
      await expect(paymentRow(page, id).locator(".status")).toHaveText("подтверждено");

      const setMode = async (label, value) => {
        await modeSelect.selectOption({ label });
        const sent = operator.waitForRequest((request) => request.method() === "POST" &&
          new URL(request.url()).pathname === "/demo/mode");
        await operator.getByRole("button", { name: "Сменить режим" }).click();
        expect((await sent).postDataJSON()).toEqual({ mode: value });
        await expect(operator.locator("#feedback")).toHaveText("Режим изменён: " + label + ".");
      };
      await setMode("авто", "auto");
      expect(await currentMode(mock)).toBe("auto");
      await setMode("ручной", "manual");
      expect(await currentMode(mock)).toBe("manual");

      await signInRu(admin, "admin");
      // The switcher stays for a signed-in admin in the shop (FR-2).
      await expect(switcher(admin)).toBeVisible();
      await expect(langButton(admin, "RU")).toHaveAttribute("aria-pressed", "true");
      await expect(admin.locator(".office-intro h1")).toHaveText("Сверка");
      await expect(admin.locator(".office-tag")).toHaveText("Бэк-офис");
      const started = admin.waitForResponse((response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname === "/api/reconciliations");
      await admin.getByRole("button", { name: "Начать сверку" }).click();
      const response = await started;
      expect(response.status()).toBe(202);
      expect(response.request().postDataJSON()).toEqual({});
      const { id: runId } = await response.json();
      await expect(admin.locator("#run-feedback")).toHaveText("Запуск начат · " + runId);
      const run = admin.locator("article").filter({
        has: admin.getByRole("heading", { name: new RegExp("^завершён(?: с проблемами)? · " + runId + "$") }),
      });
      await expect(run).toHaveCount(1, { timeout: 15_000 });
      await expect(run.locator(".run-counts")).toHaveText(
        /^\d[\d\u00a0]* плат(?:ёж проверен|ежа проверено|ежей проверено) · \d[\d\u00a0]* восстановлен[о]? · \d[\d\u00a0]* уже обработан[о]?$/);
      await expect(run.locator(".run-time")).toContainText("Начат");
    } finally {
      await mode(mock, original);
      await mock.dispose();
      await operator.close();
      await admin.close();
    }
  });

  test("003 AC-10 | in Russian both pages load only their own script and stylesheet and fit a 375 px phone", async ({ page, browser, baseURL }) => {
    const signedOut = recordRequests(page);
    await page.goto("/");
    await expectRussianShop(page);
    await expect(page.locator("li.product").first()).toBeVisible();
    await page.waitForLoadState("networkidle");
    expectOwnAssets(signedOut, new URL(baseURL).origin);

    const operatorAssets = await browser.newPage();
    try {
      const requests = recordRequests(operatorAssets);
      await operatorAssets.goto(operatorUrl + "/demo");
      await expect(operatorAssets.getByRole("button", { name: "Войти" })).toBeVisible();
      await operatorAssets.waitForLoadState("networkidle");
      expectOwnAssets(requests, new URL(operatorUrl).origin);
    } finally {
      await operatorAssets.close();
    }

    await page.setViewportSize(phone);
    await page.goto("/");
    await expect(page.locator("li.product").first()).toBeVisible();
    await expectNoOverflow(page);

    const { order, unroute } = await withFakeOrder(page);
    try {
      await signInRu(page, "shopper");
      const row = page.locator("#orders").getByRole("row").filter({ hasText: order.id });
      await expect(row).toHaveCount(1);
      await expect(page.locator("#balance")).not.toBeEmpty();
      // A refresh can replace the row between finding and measuring the button.
      await expect(async () => {
        const pay = await row.getByRole("button", { name: /^Оплатить / }).boundingBox();
        expect(pay).not.toBeNull();
        expect(pay.x).toBeGreaterThanOrEqual(0);
        expect(pay.x + pay.width).toBeLessThanOrEqual(phone.width);
      }).toPass({ timeout: 5_000 });
      await expectNoOverflow(page);
    } finally {
      await unroute();
    }

    await page.locator("#sign-out").click();
    await expect.poll(() => new URL(page.url()).pathname).toBe("/sign-in");
    await expect(page.locator("#login")).toBeVisible();
    await expectNoOverflow(page);
    await signInRu(page, "admin");
    await expect(page.getByRole("button", { name: "Начать сверку" })).toBeVisible();
    await expect(page.locator("#runs article").first()).toBeVisible();
    await expectNoOverflow(page);

    const operator = await browser.newPage({ viewport: phone });
    try {
      await signInOperatorRu(operator);
      await expect(operator.locator("html")).toHaveAttribute("lang", "ru");
      await expectNoOverflow(operator);
    } finally {
      await operator.close();
    }
  });

  test("003 AC-11 | the switcher works from the keyboard with a visible focus ring on both pages", async ({ page, browser }) => {
    const ru = '.lang-switch button[lang="ru"]';
    const en = '.lang-switch button[lang="en"]';
    await page.goto("/");
    await expectRussianShop(page);
    await tabTo(page, ru);
    await expectFocusRing(page, ru);
    await page.keyboard.press("Tab");
    await expectFocusRing(page, en);
    await page.keyboard.press("Enter");
    await expect(langButton(page, "EN")).toHaveAttribute("aria-pressed", "true");
    await expect(langButton(page, "RU")).toHaveAttribute("aria-pressed", "false");
    await expectEnglishShop(page);
    await expectFocusRing(page, en);
    await page.keyboard.press("Shift+Tab");
    await expectFocusRing(page, ru);
    await page.keyboard.press("Space");
    await expectRussianShop(page);
    // The sign-in part: on /sign-in Username has the focus, and Shift+Tab reaches EN.
    await page.goto("/sign-in");
    await expect(page.getByLabel("Имя пользователя")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expectFocusRing(page, en);
    await page.keyboard.press("Enter");
    await expectEnglishSignIn(page);

    const operator = await browser.newPage();
    try {
      await operator.goto(operatorUrl + "/demo");
      await expect(operator.locator("html")).toHaveAttribute("lang", "ru");
      await tabTo(operator, en);
      await expectFocusRing(operator, en);
      await operator.keyboard.press("Space");
      await expect(langButton(operator, "EN")).toHaveAttribute("aria-pressed", "true");
      await expect(operator.locator("html")).toHaveAttribute("lang", "en");
      await expect(operator.getByRole("button", { name: "Sign in" })).toBeVisible();
      await operator.keyboard.press("Shift+Tab");
      await expectFocusRing(operator, ru);
      await operator.keyboard.press("Enter");
      await expect(langButton(operator, "RU")).toHaveAttribute("aria-pressed", "true");
      await expect(operator.locator("html")).toHaveAttribute("lang", "ru");
      await expect(operator.getByRole("button", { name: "Войти" })).toBeVisible();
    } finally {
      await operator.close();
    }
  });
});

test.describe("English pin of the 001 and 002 suites", () => {
  test("003 NFR-1 | the config's English pin reaches every kind of page a test opens", async ({ page, browser, context }) => {
    const views = [
      ["fixture page", page],
      ["browser.newPage()", await browser.newPage()],
      ["browser.newPage({ viewport })", await browser.newPage({ viewport: phone })],
      ["context.newPage()", await context.newPage()],
    ];
    try {
      for (const [name, view] of views) {
        await test.step(name, async () => {
          await view.goto("/sign-in");
          await expect(view.locator("html")).toHaveAttribute("lang", "en");
          await expect(view.getByRole("button", { name: "Sign in" })).toBeVisible();
          await view.goto(operatorUrl + "/demo");
          await expect(view.locator("html")).toHaveAttribute("lang", "en");
          await expect(view.getByRole("button", { name: "Sign in" })).toBeVisible();
          await expect(view.getByRole("heading", { level: 1 })).toHaveText("Sandbox payments");
        });
      }
    } finally {
      for (const [, view] of views.slice(1)) await view.close();
    }
  });
});
