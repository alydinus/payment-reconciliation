import { test, expect } from "@playwright/test";

/*
 * Spec 005 sign-in page checks. This file shares the Compose database with the other suites.
 * Every test here is read only: it signs in, signs out and looks, but never tops up, pays,
 * reconciles or changes the operator, so it depends on no account state.
 */

const secrets = {
  shopper: process.env.SHOPPER_PASSWORD,
  other: process.env.OTHER_PASSWORD,
  admin: process.env.ADMIN_PASSWORD,
};
const phone = { width: 375, height: 812 };
const SESSION_CHANGED = "Your session changed. Sign in to continue.";

const path = (page) => new URL(page.url()).pathname;
const headerLink = (page) => page.locator(".site-header").getByRole("link", { name: "Sign in", exact: true });

function password(role) {
  if (!secrets[role]) throw new Error("Set the browser test credentials or use npm run test:compose.");
  return secrets[role];
}

/** Fills and submits the form on the page as it is, without navigating. */
async function submitSignIn(page, role, secret = password(role)) {
  await page.getByLabel("Username").fill(role);
  await page.getByLabel("Password").fill(secret);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function signIn(page, role) {
  await page.goto("/sign-in");
  await submitSignIn(page, role);
  await expect(page.locator("#identity")).toHaveText("Signed in as " + role);
}

/** The sign-in view: the form and the header without the storefront. */
async function expectSignInView(page) {
  await expect.poll(() => path(page)).toBe("/sign-in");
  await expect(page.locator("#login")).toBeVisible();
  await expect(page.locator("#signin-title")).toHaveText("Your Northwire account");
  await expect(page.getByText("Your orders and store credit appear on the storefront after sign-in.")).toBeVisible();
  await expect(page.locator(".site-header .brand")).toBeVisible();
  await expect(page.locator(".lang-switch")).toBeVisible();
  await expect(page.locator("li.product")).toHaveCount(0);
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Categories" })).toHaveCount(0);
  await expect(page.locator("#header-sign-in")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(1);
}

/** The signed-out storefront: catalog and header link, but no form. */
async function expectSignedOutStorefront(page) {
  await expect.poll(() => path(page)).toBe("/");
  await expect(page.locator("li.product").first()).toBeVisible();
  await expect(page.locator("#header-sign-in")).toBeVisible();
  await expect(page.locator("#login")).toHaveCount(0);
}

/** Marks the current document, so a later check can tell whether the page was reloaded. */
const markDocument = (page) => page.evaluate(() => { window.__sameDocument = true; });
const sameDocument = (page) => page.evaluate(() => window.__sameDocument === true);

/** Elements reaching past the right edge. */
async function expectNoPageOverflow(page) {
  const result = await page.evaluate(() => {
    const limit = window.innerWidth + 1;
    return {
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
      wide: [...document.querySelectorAll("body *")]
        .filter((node) => node.getBoundingClientRect().right > limit)
        .map((node) => node.tagName.toLowerCase() + (node.id ? "#" + node.id : "")),
    };
  });
  expect(result.scroll).toBeLessThanOrEqual(result.client);
  expect(result.wide).toEqual([]);
}

test("005 AC-1 | a signed-out visitor sees the storefront with a sign-in link and no form", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".site-header .brand-name")).toHaveText("Northwire");
  await expect(page.getByRole("searchbox", { name: "Search products" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Categories" })).toBeVisible();
  expect(await page.locator("li.product").count()).toBeGreaterThanOrEqual(8);

  // The header link is the only way to sign in from here: no note, no form.
  await expect(page.locator("#sign-in-note")).toHaveCount(0);
  await expect(page.getByText("Your orders and store credit appear on the storefront after sign-in.")).toHaveCount(0);
  await expect(headerLink(page)).toHaveAttribute("href", "/sign-in");
  await expect(headerLink(page)).toHaveAttribute("id", "header-sign-in");

  await expect(page.locator("#login")).toHaveCount(0);
  await expect(page.getByLabel("Username")).toHaveCount(0);
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(0);
});

test("005 AC-2 and AC-12 | the header link opens the sign-in page without a reload, with Username focused", async ({ page, context }) => {
  await page.goto("/");
  await markDocument(page);
  await headerLink(page).click();
  await expectSignInView(page);
  await expect(page.getByLabel("Username")).toBeFocused();
  expect(await sameDocument(page)).toBe(true);

  // The brand leads back to the storefront, also without a reload.
  await page.locator(".site-header .brand").click();
  await expectSignedOutStorefront(page);
  expect(await sameDocument(page)).toBe(true);

  // From the keyboard: Enter on the header link.
  await headerLink(page).focus();
  await page.keyboard.press("Enter");
  await expectSignInView(page);
  await expect(page.getByLabel("Username")).toBeFocused();
  expect(await sameDocument(page)).toBe(true);

  // A modifier click is left to the browser: a new tab opens the page, this one stays.
  await page.locator(".site-header .brand").click();
  await expectSignedOutStorefront(page);
  const opened = context.waitForEvent("page");
  await headerLink(page).click({ modifiers: ["ControlOrMeta"] });
  const tab = await opened;
  try {
    await tab.waitForLoadState();
    await expectSignInView(tab);
  } finally {
    await tab.close();
  }
  expect(path(page)).toBe("/");
  await expect(page.locator("#login")).toHaveCount(0);
});

test("005 AC-3 | signing in on the sign-in page shows the storefront for a shopper and the back office for admin", async ({ page, browser }) => {
  await page.goto("/sign-in");
  await submitSignIn(page, "shopper");
  await expect(page.locator("#identity")).toHaveText("Signed in as shopper");
  await expect.poll(() => path(page)).toBe("/");
  await expect(page.locator("#account")).toBeVisible();
  await expect(page.locator("#balance")).not.toBeEmpty();
  await expect(page.locator("li.product").first()).toBeVisible();
  await expect(page.locator("#login")).toHaveCount(0);
  await expect(page.locator("#header-sign-in")).toHaveCount(0);

  const admin = await browser.newPage();
  try {
    await admin.goto("/sign-in");
    await submitSignIn(admin, "admin");
    await expect(admin.locator("#identity")).toHaveText("Signed in as admin");
    await expect.poll(() => path(admin)).toBe("/");
    await expect(admin.locator("#operator")).toBeVisible();
    await expect(admin.getByRole("button", { name: "Start reconciliation" })).toBeVisible();
    await expect(admin.locator("li.product")).toHaveCount(0);
    await expect(admin.locator("#login")).toHaveCount(0);
    await expect(admin.locator("#header-sign-in")).toHaveCount(0);
  } finally {
    await admin.close();
  }
});

test("005 AC-4 | a wrong password stays on the sign-in page with the failure message", async ({ page }) => {
  await page.goto("/sign-in");
  await submitSignIn(page, "shopper", "not-the-password");
  await expect(page.locator("#login-feedback")).toHaveText("Sign-in failed.");
  expect(path(page)).toBe("/sign-in");
  await expectSignInView(page);
  await expect(page.locator("#identity")).toBeEmpty();
});

test("005 AC-14 | an old message is gone on a later visit, and a page change starts at the top", async ({ page }) => {
  await page.goto("/sign-in");
  await submitSignIn(page, "shopper", "not-the-password");
  await expect(page.locator("#login-feedback")).toHaveText("Sign-in failed.");
  await page.locator(".site-header .brand").click();
  await expect.poll(() => path(page)).toBe("/");

  // Scrolled down the catalog, then the header link, clicked by script so Playwright does not scroll
  // up to it first: the sign-in page must still start at its top.
  await page.evaluate(() => window.scrollTo(0, 1000));
  const scrolledTo = await page.evaluate(() => window.scrollY);
  expect(scrolledTo).toBeGreaterThan(0);
  await headerLink(page).evaluate((link) => link.click());
  await expect.poll(() => path(page)).toBe("/sign-in");
  await expect(page.locator("#login-feedback")).toBeEmpty();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  // Back returns to the storefront where the visitor left it.
  await page.goBack();
  await expect.poll(() => path(page)).toBe("/");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolledTo);
});

test("005 AC-14 | a sign-in that fails after the visitor left leaves no message for the next visit", async ({ page }) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route("**/login", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/sign-in");
  await submitSignIn(page, "shopper", "not-the-password");
  await page.locator(".site-header .brand").click();
  await expect.poll(() => path(page)).toBe("/");
  const reply = page.waitForResponse("**/login");
  release();
  expect((await reply).status()).toBe(401);
  await page.unroute("**/login");
  await headerLink(page).click();
  await expect.poll(() => path(page)).toBe("/sign-in");
  // The button stays disabled until the app has handled the late reply, so the check below sees its outcome.
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await expect(page.locator("#login-feedback")).toBeEmpty();
});

test("005 AC-5 and AC-12 | signing out leads to the sign-in page with Username focused", async ({ page }) => {
  await signIn(page, "shopper");
  await expect.poll(() => path(page)).toBe("/");
  await page.locator("#sign-out").click();
  await expectSignInView(page);
  await expect(page.getByLabel("Username")).toBeFocused();
  await expect(page.locator("#identity")).toBeEmpty();
  await expect(page.locator("#account")).toBeHidden();
});

test("005 AC-6 | another tab signing out sends this tab to the sign-in page with the session message", async ({ page, context }) => {
  await signIn(page, "shopper");
  const sibling = await context.newPage();
  try {
    await signIn(sibling, "shopper");
    await sibling.locator("#sign-out").click();
    await expectSignInView(sibling);
  } finally {
    await sibling.close();
  }
  await page.bringToFront();
  // The poll, or any action, finds the session gone.
  await expectSignInView(page);
  await expect(page.locator("#login-feedback")).toHaveText(SESSION_CHANGED);
  await expect(page.getByLabel("Username")).toBeFocused();
  await expect(page.locator("#account")).toBeHidden();
});

test("005 AC-6 | another tab signing in as someone else sends this tab to the sign-in page with the session message", async ({ page, context }) => {
  await signIn(page, "shopper");
  const sibling = await context.newPage();
  try {
    await signIn(sibling, "other");
  } finally {
    await sibling.close();
  }
  await page.bringToFront();
  await expectSignInView(page);
  await expect(page.locator("#login-feedback")).toHaveText(SESSION_CHANGED);
  await expect(page.getByLabel("Username")).toBeFocused();
});

test("005 AC-7 | a signed-in shopper who opens the sign-in page is sent to the storefront", async ({ page }) => {
  await signIn(page, "shopper");
  await page.goto("/sign-in");
  await expect.poll(() => path(page)).toBe("/");
  await expect(page.locator("#identity")).toHaveText("Signed in as shopper");
  await expect(page.locator("#account")).toBeVisible();
  await expect(page.locator("#login")).toHaveCount(0);
});

test("005 AC-8 and AC-12 | Back, Forward and reload show the right page, and sign-in replaces its history entry", async ({ page }) => {
  await page.goto("/");
  await headerLink(page).click();
  await expectSignInView(page);

  await page.goBack();
  await expectSignedOutStorefront(page);

  await page.goForward();
  await expectSignInView(page);
  await expect(page.getByLabel("Username")).toBeFocused();

  await page.reload();
  await expectSignInView(page);
  await expect(page.getByLabel("Username")).toBeFocused();

  // Sign-in replaces the /sign-in entry: the history does not grow, so Back cannot reach the form.
  const entriesBefore = await page.evaluate(() => window.history.length);
  await submitSignIn(page, "shopper");
  await expect(page.locator("#identity")).toHaveText("Signed in as shopper");
  await expect.poll(() => path(page)).toBe("/");
  expect(await page.evaluate(() => window.history.length)).toBe(entriesBefore);

  await page.goBack();
  await expect.poll(() => path(page)).toBe("/");
  await expect(page.locator("#identity")).toHaveText("Signed in as shopper");
  await expect(page.locator("#account")).toBeVisible();
  await expect(page.locator("#login")).toHaveCount(0);
});

test("005 AC-9 | the sign-in page loads only the shop's own script and stylesheet", async ({ page }) => {
  const requests = [];
  page.on("request", (request) => requests.push(request));
  const response = await page.goto("/sign-in");
  expect(response.status()).toBe(200);
  await expectSignInView(page);
  const origin = new URL(page.url()).origin;
  expect(requests.map((request) => request.url()).filter((url) => new URL(url).origin !== origin)).toEqual([]);
  const paths = requests.map((request) => new URL(request.url()).pathname);
  expect(paths.filter((item) => item.endsWith(".js"))).toHaveLength(1);
  expect(paths.filter((item) => item.endsWith(".css"))).toHaveLength(1);
});

test("005 AC-10 | the sign-in page fits a 375 px phone in English and Russian, with a focus ring on every control", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto("/sign-in");
  await expectSignInView(page);

  /** Starts at the brand and tabs through every control, checking each shows its focus. */
  const expectFocusOnEveryControl = async () => {
    // A key press first, so the scripted focus on the brand counts as keyboard focus.
    await page.keyboard.press("Shift");
    await page.locator(".site-header .brand").focus();
    const reached = [];
    const expected = ["a", "button", "button", "input[username]", "input[password]", "button"];
    for (let index = 0; index < expected.length; index++) {
      if (index > 0) await page.keyboard.press("Tab");
      const focus = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element || element === document.body) return null;
        return {
          name: element.tagName.toLowerCase() + (element.getAttribute("name") ? "[" + element.getAttribute("name") + "]" : ""),
          visible: element.matches(":focus-visible"),
          outline: getComputedStyle(element).outlineStyle,
        };
      });
      expect(focus).not.toBeNull();
      expect(focus.visible, focus.name).toBe(true);
      expect(focus.outline, focus.name).not.toBe("none");
      reached.push(focus.name);
    }
    expect(reached).toEqual(expected);
  };

  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByLabel("Username")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expectNoPageOverflow(page);
  await expectFocusOnEveryControl();

  await page.locator(".lang-switch").getByRole("button", { name: "RU", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page).toHaveTitle("Northwire · Электроника");
  await expect(page.locator("#signin-title")).toHaveText("Ваш аккаунт Northwire");
  await expect(page.getByText("После входа заказы и баланс появятся на витрине.")).toBeVisible();
  await expect(page.getByLabel("Имя пользователя")).toBeVisible();
  await expect(page.getByLabel("Пароль")).toBeVisible();
  await expect(page.getByRole("button", { name: "Войти" })).toBeVisible();
  const text = await page.locator("body").innerText();
  for (const english of ["Sign in", "Username", "Password", "Your Northwire account", "store credit", "Northwire is a demo store"]) {
    expect(text, english).not.toContain(english);
  }
  await expectNoPageOverflow(page);
  await expectFocusOnEveryControl();

  // The storefront's header link is translated too.
  await page.locator(".site-header .brand").click();
  await expect(page.locator(".site-header").getByRole("link", { name: "Войти", exact: true })).toHaveAttribute("id", "header-sign-in");
});

test("005 AC-10 | at 375 px the header's sign-in link is on screen and reachable by keyboard, in English and Russian", async ({ page }) => {
  // With no note on the storefront, this link is the only way to the sign-in page.
  await page.setViewportSize(phone);
  await page.goto("/");
  for (const [language, name] of [["EN", "Sign in"], ["RU", "Войти"]]) {
    await page.locator(".lang-switch").getByRole("button", { name: language, exact: true }).click();
    const link = page.locator(".site-header").getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("id", "header-sign-in");
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box.x, language).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, language).toBeLessThanOrEqual(phone.width);

    // From the brand, Tab passes the search field and reaches the link. A key press first, so the
    // scripted focus on the brand counts as keyboard focus.
    await page.keyboard.press("Shift");
    await page.locator(".site-header .brand").focus();
    await page.keyboard.press("Tab");
    await expect(page.locator("#search")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    expect(await link.evaluate((node) => node.matches(":focus-visible")), language).toBe(true);
  }
  await expectNoPageOverflow(page);
});

test("005 AC-12 | a direct visit and an ended session (401) show the sign-in page with Username focused", async ({ page, context }) => {
  await page.goto("/sign-in");
  await expectSignInView(page);
  await expect(page.getByLabel("Username")).toBeFocused();

  await signIn(page, "shopper");
  await expect.poll(() => path(page)).toBe("/");
  await expect(page.locator("#account")).toBeVisible();
  // The cookie goes, so the next /api/account reply is a 401.
  const denied = page.waitForResponse((response) => response.url().endsWith("/api/account") && response.status() === 401);
  await context.clearCookies();
  await denied;
  await expectSignInView(page);
  await expect(page.locator("#login-feedback")).toHaveText(SESSION_CHANGED);
  await expect(page.getByLabel("Username")).toBeFocused();
});
