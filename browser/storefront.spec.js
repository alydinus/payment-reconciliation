import { test, expect } from "@playwright/test";

/*
 * Spec 002 storefront checks. This file shares the Compose database with flows.spec.js,
 * which runs first and leaves any account state behind. Every test here is read only:
 * it signs in and looks, but never tops up, pays, reconciles or changes the operator.
 * Tests that need a particular account state (no orders, an unknown status, an unpaid
 * seed order, a large balance) rewrite the /api/account reply inside the browser with
 * routeAccount, so they never depend on what flows.spec.js left behind.
 */

const secrets = {
  shopper: process.env.SHOPPER_PASSWORD,
  other: process.env.OTHER_PASSWORD,
  admin: process.env.ADMIN_PASSWORD,
};
const operatorUrl = process.env.OPERATOR_URL || "http://localhost:8081";
const phone = { width: 375, height: 812 };
// The seeded order of "other" and the product it is always shown as.
const OTHER_SEED_ORDER = "00000000-0000-4000-8000-000000000003";
const OTHER_SEED_PRODUCT = "Halo Mini smart speaker";
const usd = (cents) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

async function signIn(page, role) {
  if (!secrets[role]) throw new Error("Set the browser test credentials or use npm run test:compose.");
  await page.goto("/");
  await page.getByLabel("Username").fill(role);
  await page.getByLabel("Password").fill(secrets[role]);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#identity")).toHaveText("Signed in as " + role);
}

async function signInOperator(page) {
  if (!secrets.admin) throw new Error("Set the browser test credentials or use npm run test:compose.");
  await page.goto(operatorUrl + "/demo");
  await page.getByLabel("Password").fill(secrets.admin);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator("#controls")).toBeVisible();
}

/**
 * Serves the real /api/account reply with edit applied to its JSON, until the returned
 * function is awaited. Read only: the request still reaches the shop, and nothing is written.
 */
async function routeAccount(page, edit) {
  const handler = async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    return route.fulfill({ response, json: edit(await response.json()) });
  };
  await page.route("**/api/account", handler);
  return () => page.unroute("**/api/account", handler);
}

/** Collects every request the page makes from now on. */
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

async function expectNoPageOverflow(page) {
  const sizes = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth,
  }));
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.client);
  expect(await overflowingElements(page)).toEqual([]);
}

test("002 AC-1 | a signed-out visitor sees the storefront and a sign-in panel", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".site-header .brand-name")).toHaveText("Northwire");
  await expect(page.getByRole("searchbox", { name: "Search products" })).toBeVisible();
  const categories = page.getByRole("navigation", { name: "Categories" });
  await expect(categories).toBeVisible();
  expect(await categories.getByRole("button").count()).toBeGreaterThanOrEqual(5);
  await expect(categories.getByRole("button", { name: "All", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await page.locator("li.product").count()).toBeGreaterThanOrEqual(8);
  await expect(page.locator("#login")).toBeVisible();
  await expect(page.getByLabel("Username")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByText("Orders and store credit appear here after sign-in.")).toBeVisible();
  await expect(page.locator("#account")).toBeHidden();
  await expect(page.locator("#wallet-chip")).toHaveCount(0);
  await expect(page.locator("#identity")).toBeEmpty();
  await expect(page.locator("#balance")).toBeEmpty();
});

test("002 AC-2 | search and categories narrow the catalog, and an empty result can be cleared", async ({ page }) => {
  await page.goto("/");
  const products = page.locator("li.product");
  const total = await products.count();
  expect(total).toBeGreaterThanOrEqual(8);
  const search = page.getByRole("searchbox", { name: "Search products" });

  const fragment = "lamp";
  await search.fill(fragment);
  await expect.poll(() => products.count()).toBeLessThan(total);
  const names = await products.locator("h3").allTextContents();
  expect(names.length).toBeGreaterThan(0);
  for (const name of names) expect(name.toLowerCase()).toContain(fragment);

  await search.fill("");
  await expect(products).toHaveCount(total);
  const audio = page.getByRole("navigation", { name: "Categories" }).getByRole("button", { name: "Audio", exact: true });
  await audio.click();
  await expect(audio).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => products.count()).toBeLessThan(total);
  const categories = await products.locator(".product-category").allTextContents();
  expect(categories.length).toBeGreaterThan(0);
  expect(new Set(categories)).toEqual(new Set(["Audio"]));

  await search.fill("no such gadget zzz");
  await expect(products).toHaveCount(0);
  const empty = page.locator(".empty-state");
  await expect(empty).toContainText("Nothing matches");
  await empty.getByRole("button", { name: "Clear filters" }).click();
  await expect(products).toHaveCount(total);
  await expect(search).toHaveValue("");
  // The button that had the focus is gone, so the search field takes it.
  await expect(search).toBeFocused();
  await expect(page.getByRole("navigation", { name: "Categories" }).getByRole("button", { name: "All", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await expect(audio).toHaveAttribute("aria-pressed", "false");
});

test("002 AC-3 | the wishlist toggle stays in the tab and sends nothing", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  const wish = page.locator("li.product").first().locator("button.wish");
  await expect(wish).toHaveAttribute("aria-pressed", "false");

  const requests = recordRequests(page);
  await wish.click();
  await expect(wish).toHaveAttribute("aria-pressed", "true");
  await page.waitForTimeout(1_000);
  expect(requests.map((request) => request.method() + " " + request.url())).toEqual([]);

  // The locator is re-resolved on each use, so it still finds the button after a reload.
  await page.reload();
  await expect(wish).toHaveAttribute("aria-pressed", "true");
  await wish.click();
  await expect(wish).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  await expect(wish).toHaveAttribute("aria-pressed", "false");
});

test("002 AC-5 | a seeded order shows as its product, and the header shows the balance", async ({ page }) => {
  await signIn(page, "other");
  const row = page.locator("#orders").getByRole("row").filter({ hasText: OTHER_SEED_ORDER });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText(OTHER_SEED_PRODUCT);
  await expect(row).toContainText("$80.00");
  await expect(row.locator("svg.art")).toHaveCount(1);
  await expect(row.locator("svg.art")).toHaveAttribute("aria-hidden", "true");
  await expect(row.locator(".id").first()).toHaveAttribute("title", OTHER_SEED_ORDER);
  // An order is billed at its own amount, never at a catalog price.
  await expect(row.locator(".price-tag")).toHaveCount(0);
  const { orders } = await (await page.request.get("/api/account")).json();
  const seeded = orders.find((order) => order.id === OTHER_SEED_ORDER);
  expect(seeded).toBeTruthy();
  await expect(row.locator('td[data-label="Price"]')).toHaveText(usd(seeded.amountCents));

  const balance = page.locator("#balance");
  const chip = page.locator("#wallet-chip .wallet-chip-amount");
  await expect(page.locator("#wallet-chip")).toBeVisible();
  // Both are refreshed by the one-second poll, so compare them until they agree.
  await expect(async () => {
    const shown = await balance.textContent();
    expect(shown).toMatch(/^\$\d[\d,]*\.\d{2}$/);
    expect(await chip.textContent()).toBe(shown);
  }).toPass({ timeout: 5_000 });
  await expect(page.locator("#wallet-chip").getByRole("button")).toHaveCount(0);
});

test("002 AC-6 | a quick amount fills the field and starts no top-up", async ({ page }) => {
  await signIn(page, "other");
  const amount = page.getByLabel("Amount (USD)");
  await expect(amount).toBeVisible();
  const topUps = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/top-ups") topUps.push(request.url());
  });
  await page.locator("#top-up").getByRole("button", { name: "$50", exact: true }).click();
  await expect(amount).toHaveValue("50.00");
  await page.waitForTimeout(1_500);
  expect(topUps).toEqual([]);
  await expect(page.locator("#top-up-feedback")).toBeEmpty();
  await amount.fill("");
  await expect(amount).toHaveValue("");
});

test("002 AC-8 | shop and operator pages load only their own script and stylesheet", async ({ page, browser, baseURL }) => {
  const shopOrigin = new URL(baseURL).origin;
  const signedOut = recordRequests(page);
  await page.goto("/");
  await expect(page.locator("li.product").first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  expectOwnAssets(signedOut, shopOrigin);

  await signIn(page, "other");
  const signedIn = recordRequests(page);
  await page.reload();
  await expect(page.locator("#balance")).not.toBeEmpty();
  await page.waitForTimeout(1_500);
  expectOwnAssets(signedIn, shopOrigin);

  const operator = await browser.newPage();
  try {
    const before = recordRequests(operator);
    await operator.goto(operatorUrl + "/demo");
    await expect(operator.getByRole("button", { name: "Sign in" })).toBeVisible();
    await operator.waitForLoadState("networkidle");
    expectOwnAssets(before, new URL(operatorUrl).origin);

    await operator.getByLabel("Password").fill(secrets.admin);
    await operator.getByRole("button", { name: "Sign in" }).click();
    await expect(operator.locator("#controls")).toBeVisible();
    const after = recordRequests(operator);
    await operator.reload();
    await expect(operator.locator("#controls")).toBeVisible();
    await operator.waitForLoadState("networkidle");
    expectOwnAssets(after, new URL(operatorUrl).origin);
  } finally {
    await operator.close();
  }
});

test("002 AC-9 | the shop, signed out, as a shopper and as admin, and the operator page fit a 375 px phone", async ({ page, browser }) => {
  await page.setViewportSize(phone);
  await page.goto("/");
  await expect(page.locator("li.product").first()).toBeVisible();
  await expectNoPageOverflow(page);

  await signIn(page, "other");
  await expect(page.locator("#orders").getByRole("row").filter({ hasText: OTHER_SEED_ORDER })).toHaveCount(1);
  await expect(page.locator("#balance")).not.toBeEmpty();
  await expectNoPageOverflow(page);

  await page.locator("#sign-out").click();
  await expect(page.locator("#login")).toBeVisible();
  await signIn(page, "admin");
  await expect(page.locator("#operator")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start reconciliation" })).toBeVisible();
  await expectNoPageOverflow(page);

  const operator = await browser.newPage({ viewport: phone });
  try {
    await signInOperator(operator);
    await expectNoPageOverflow(operator);
  } finally {
    await operator.close();
  }
});

test("002 FR-1 | signing out clears the catalog search", async ({ page }) => {
  await signIn(page, "other");
  const search = page.getByRole("searchbox", { name: "Search products" });
  const products = page.locator("li.product");
  await expect(products.first()).toBeVisible();
  const total = await products.count();
  await search.fill("lamp");
  await expect(products).toHaveCount(1);
  await page.locator("#sign-out").click();
  await expect(page.locator("#login")).toBeVisible();
  // The next person starts from the full catalog.
  await expect(search).toHaveValue("");
  await expect(products).toHaveCount(total);
});

test("002 AC-10 | the admin back office shows no store, and Ledgerline counts match its records", async ({ page, browser }) => {
  await signIn(page, "admin");
  await expect(page.locator("#operator")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start reconciliation" })).toBeVisible();
  await expect(page.locator(".art")).toHaveCount(0);
  await expect(page.locator("li.product")).toHaveCount(0);
  await expect(page.locator("#search")).toHaveCount(0);
  await expect(page.locator("#wallet-chip")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Categories" })).toHaveCount(0);

  const operator = await browser.newPage();
  try {
    await signInOperator(operator);
    await expect(operator.locator(".topbar .brand-name")).toHaveText("Ledgerline");
    const rows = operator.locator("#records tbody tr");
    await expect(rows.first()).toBeVisible();
    const statuses = await rows.locator(".pill").allTextContents();
    const kpi = async (name) => Number(await operator.locator(".kpi").filter({
      has: operator.locator("dt", { hasText: name }),
    }).locator("dd").textContent());
    expect(await kpi("All payments")).toBe(statuses.length);
    for (const status of ["pending", "confirmed", "failed"]) {
      const label = status[0].toUpperCase() + status.slice(1);
      expect(await kpi(label)).toBe(statuses.filter((value) => value.trim() === status).length);
    }
  } finally {
    await operator.close();
  }
});

test("002 AC-11 | focus is visible, art is hidden from assistive technology and reduced motion stops animation", async ({ page, browser }) => {
  const expectVisibleFocus = async (view, presses) => {
    for (let index = 0; index < presses; index++) {
      await view.keyboard.press("Tab");
      const focus = await view.evaluate(() => {
        const element = document.activeElement;
        if (!element || element === document.body) return null;
        return {
          name: element.tagName + (element.id ? "#" + element.id : ""),
          visible: element.matches(":focus-visible"),
          outline: getComputedStyle(element).outlineStyle,
        };
      });
      expect(focus).not.toBeNull();
      expect(focus.visible).toBe(true);
      expect(focus.outline, focus.name).not.toBe("none");
    }
  };
  // A key press first, so a scripted focus counts as keyboard focus and :focus-visible applies.
  const expectFocusRing = async (view, locator, name) => {
    await expect(locator).toBeVisible();
    await view.keyboard.press("Shift");
    await locator.focus();
    const focus = await locator.evaluate((element) => ({
      focused: element === document.activeElement,
      visible: element.matches(":focus-visible"),
      outline: getComputedStyle(element).outlineStyle,
    }));
    expect(focus, name).toEqual({ focused: true, visible: true, outline: expect.not.stringMatching(/^none$/) });
  };
  const unhiddenSvgs = (view) => view.locator("svg").evaluateAll((nodes) =>
    nodes.filter((node) => node.getAttribute("aria-hidden") !== "true").map((node) => node.outerHTML.slice(0, 80)));

  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".hero-art")).toBeVisible();
  expect(await page.locator(".hero-art").evaluate((node) => getComputedStyle(node).animationName)).toBe("none");
  expect(await unhiddenSvgs(page)).toEqual([]);
  await expectVisibleFocus(page, 6);
  await expectFocusRing(page, page.locator("li.product").first().locator("button.wish"), "wishlist button");

  // Shown as unpaid in the browser only, so the Pay button exists whatever flows.spec.js did.
  const unroute = await routeAccount(page, (account) => ({
    ...account,
    orders: account.orders.map((order) => (order.id === OTHER_SEED_ORDER ? { ...order, status: "unpaid" } : order)),
  }));
  await signIn(page, "other");
  await expect(page.locator("#orders svg.art").first()).toBeVisible();
  expect(await unhiddenSvgs(page)).toEqual([]);
  const topUp = page.locator("#top-up");
  await expectFocusRing(page, topUp.locator("button.quick").first(), "quick amount");
  await expectFocusRing(page, topUp.getByRole("button", { name: "Add funds" }), "Add funds");
  // Focused only: the order is never paid here.
  const seededRow = page.locator("#orders").getByRole("row").filter({ hasText: OTHER_SEED_ORDER });
  await expectFocusRing(page, seededRow.getByRole("button", { name: /^Pay / }), "Pay button");
  await unroute();

  const operator = await browser.newPage();
  try {
    await operator.goto(operatorUrl + "/demo");
    await expectVisibleFocus(operator, 3);
    await operator.getByLabel("Password").fill(secrets.admin);
    await operator.getByRole("button", { name: "Sign in" }).click();
    await expect(operator.locator("#controls")).toBeVisible();
    expect(await unhiddenSvgs(operator)).toEqual([]);
    const button = operator.locator("#refresh");
    await expect(button).toBeVisible();
    await operator.emulateMedia({ reducedMotion: "no-preference" });
    expect(await button.evaluate((node) => getComputedStyle(node).transitionDuration)).not.toBe("0s");
    await operator.emulateMedia({ reducedMotion: "reduce" });
    expect(await button.evaluate((node) => getComputedStyle(node).transitionDuration)).toBe("0s");
  } finally {
    await operator.close();
  }
});

test("002 AC-12 | the header's sign-in link takes a visitor to the sign-in form", async ({ page, browser }) => {
  // At this size the catalog keeps the form below the fold, so the link has to scroll.
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  const link = page.locator(".site-header").getByRole("link", { name: "Sign in" });
  await expect(link).toBeVisible();
  await expect(page.getByLabel("Username")).not.toBeInViewport();
  await link.click();
  await expect(page.getByLabel("Username")).toBeFocused();
  await expect(page.locator("#sign-in")).toBeInViewport();
  // A link, not a button: the panel's submit stays the only "Sign in" button.
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(1);

  // The same from the keyboard: Enter on the link.
  await page.goto("/");
  await expect(page.getByLabel("Username")).not.toBeInViewport();
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Username")).toBeFocused();
  await expect(page.locator("#sign-in")).toBeInViewport();

  await signIn(page, "shopper");
  await expect(page.locator("#header-sign-in")).toHaveCount(0);
  await page.locator("#sign-out").click();
  await expect(link).toBeVisible();
  const admin = await browser.newPage();
  try {
    await signIn(admin, "admin");
    await expect(admin.locator("#header-sign-in")).toHaveCount(0);
  } finally {
    await admin.close();
  }
});

test("002 edge cases | empty orders, unknown order status and a large balance", async ({ page }) => {
  await signIn(page, "other");
  await expect(page.locator("#orders").getByRole("row").filter({ hasText: OTHER_SEED_ORDER })).toHaveCount(1);

  let unroute = await routeAccount(page, (account) => ({ ...account, orders: [] }));
  const empty = page.locator("#orders .empty-note");
  await expect(empty).toContainText("No orders yet");
  await expect(empty.getByRole("link", { name: "Browse the catalog" })).toHaveAttribute("href", "#catalog");
  await expect(page.locator("#orders table")).toHaveCount(0);
  await unroute();

  unroute = await routeAccount(page, (account) => ({
    ...account,
    balanceCents: 123456789,
    orders: account.orders.filter((order) => order.id === OTHER_SEED_ORDER).map((order) => ({ ...order, status: "refunded" })),
  }));
  const row = page.locator("#orders").getByRole("row").filter({ hasText: OTHER_SEED_ORDER });
  await expect(row.locator(".status")).toHaveText("refunded");
  await expect(row).toContainText(OTHER_SEED_PRODUCT);
  await expect(row.getByRole("button", { name: /^Pay / })).toHaveCount(0);
  await expect(page.locator("#balance")).toHaveText("$1,234,567.89");
  await expect(page.locator("#wallet-chip .wallet-chip-amount")).toHaveText("$1,234,567.89");
  // The desktop wallet card is a 19rem column: the balance must stay inside it.
  const fit = await page.locator("#balance").evaluate((node) => {
    const card = node.closest(".wallet").getBoundingClientRect();
    const box = node.getBoundingClientRect();
    return { inside: box.left >= card.left && box.right <= card.right, scroll: node.scrollWidth, client: node.clientWidth };
  });
  expect(fit.inside).toBe(true);
  expect(fit.scroll).toBeLessThanOrEqual(fit.client);
  await expectNoPageOverflow(page);
  await unroute();

  await expect(row.locator(".status")).not.toHaveText("refunded");
  await expect(page.locator("#balance")).not.toHaveText("$1,234,567.89");
});
