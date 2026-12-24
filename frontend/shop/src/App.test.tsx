// @vitest-environment jsdom
import { render, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { describe, expect, test } from "vitest";
import { json, lost, pending, useFakeServer, type FakeRequest } from "../../test/fakeServer";
import type { Account, Attempt, Entry, Order, TopUp } from "./api";
import { App } from "./App";
import { productById, productForOrder, productName } from "./catalog";
import { codeLabel, signed, topUpMessage, usd } from "./format";
import { LangProvider } from "./lang";
import { en, ru } from "./messages";

// A fresh value each run: the fake server accepts anything, and no credential is written in the source.
const PASS = crypto.randomUUID();
const WRONG_PASS = crypto.randomUUID();

const server = useFakeServer();

const ORDER_A = "00000000-0000-4000-8000-000000000001"; // shown as Arc Studio headphones
const ORDER_B = "00000000-0000-4000-8000-000000000002"; // shown as Keyline 75 keyboard
const CREATED = "2026-12-20T10:15:30Z";

function order(id: string, amountCents: number, status = "unpaid"): Order {
  return { id, amountCents, status, createdAt: CREATED };
}

function accountOf(username: string, changes: Partial<Account> = {}): Account {
  return { username, balanceCents: 0, topUps: [], orders: [], attempts: [], entries: [], ...changes };
}

/** A shopper account the test changes in place; every poll reads its current state. */
function serveAccount(account: Account) {
  server.on({ "GET /api/account": () => json(200, account) });
  return account;
}

function attempt(orderId: string, outcome: string): Attempt {
  return {
    id: "a" + Math.random().toString(16).slice(2).padEnd(8, "0"), orderId, status: outcome,
    ...(outcome === "paid" ? {} : { error: outcome }), createdAt: CREATED,
  };
}

function renderPage(role?: string) {
  if (role) sessionStorage.setItem("shop-role", role);
  // No pointer-events check: jsdom computes styles slowly, and the page has no CSS loaded here.
  const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
  render(<StrictMode><LangProvider><App /></LangProvider></StrictMode>);
  return user;
}

/** A signed-out visitor on the sign-in page. */
function renderSignIn() {
  window.history.replaceState(null, "", "/sign-in");
  return renderPage();
}

const byId = (id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error("no element #" + id);
  return element;
};
const text = (id: string) => byId(id).textContent ?? "";

/** Waits until the account has been read and shown. */
async function signedIn(account: Account) {
  await waitFor(() => expect(text("balance")).toBe(usd(account.balanceCents, "ru")));
}

// Queries are scoped to their form: role queries over the whole page are slow under jsdom.
const topUpForm = () => within(byId("top-up"));
const loginForm = () => within(byId("login"));
const amountField = () => topUpForm().getByLabelText(ru.account.amountLabel) as HTMLInputElement;
const addFunds = () => topUpForm().getByRole("button", { name: ru.account.addFunds });
const ordersTable = () => within(byId("orders"));
const keyOf = (request?: FakeRequest) => request?.headers["idempotency-key"];

describe("sign-in and session (UF-1, 001 AC-9)", () => {
  test("004 UF-1 | signing in sends the credentials and loads the shopper's account", async () => {
    const account = serveAccount(accountOf("alice", { balanceCents: 1250 }));
    server.on({ "POST /login": json(200, { username: "alice" }) });
    const user = renderSignIn();
    await user.type(loginForm().getByLabelText(ru.signIn.username), "alice");
    await user.type(loginForm().getByLabelText(ru.signIn.password), PASS);
    await user.click(loginForm().getByRole("button", { name: ru.signIn.submit }));
    await signedIn(account);
    const [login] = server.calls("POST /login");
    expect(login?.body).toEqual({ username: "alice", password: PASS });
    expect(login?.headers["x-shop-user"]).toBeUndefined();
    expect(server.calls("GET /api/account")[0]?.headers["x-shop-user"]).toBe("alice");
    expect(text("identity")).toBe(ru.header.signedInAs("alice"));
    expect(sessionStorage.getItem("shop-role")).toBe("alice");
    expect(document.getElementById("login")).toBeNull();
  });

  test("004 UF-1 | a rejected sign-in shows the failure and stays signed out", async () => {
    server.on({ "POST /login": json(401, { error: "invalid_credentials" }) });
    const user = renderSignIn();
    await user.type(loginForm().getByLabelText(ru.signIn.username), "alice");
    await user.type(loginForm().getByLabelText(ru.signIn.password), WRONG_PASS);
    await user.click(loginForm().getByRole("button", { name: ru.signIn.submit }));
    await waitFor(() => expect(text("login-feedback")).toBe(ru.feedback.signInFailed));
    expect(byId("login").hidden).toBe(false);
    expect(sessionStorage.getItem("shop-role")).toBeNull();
    expect(server.calls("GET /api/account")).toEqual([]);
  });

  test("004 UF-1 | a lost sign-in reply asks to try again", async () => {
    server.on({ "POST /login": lost });
    const user = renderSignIn();
    await user.type(loginForm().getByLabelText(ru.signIn.username), "alice");
    await user.type(loginForm().getByLabelText(ru.signIn.password), PASS);
    await user.click(loginForm().getByRole("button", { name: ru.signIn.submit }));
    await waitFor(() => expect(text("login-feedback")).toBe(ru.feedback.signInError));
    expect(loginForm().getByRole("button", { name: ru.signIn.submit })).toHaveProperty("disabled", false);
  });

  test("001 AC-9 | an account reply for another user signs the tab out with the session-changed message", async () => {
    serveAccount(accountOf("bob", { balanceCents: 999 }));
    renderPage("alice");
    await waitFor(() => expect(text("login-feedback")).toBe(ru.feedback.sessionChanged));
    expect(byId("login").hidden).toBe(false);
    expect(sessionStorage.getItem("shop-role")).toBeNull();
    // Bob's balance is never shown in Alice's tab.
    expect(text("balance")).toBe("");
    expect(document.getElementById("wallet-chip")).toBeNull();
  });

  test("001 AC-9 | a 401 on the account poll signs the tab out with the session-changed message", async () => {
    server.on({ "GET /api/account": json(401, { error: "unauthenticated" }) });
    renderPage("alice");
    await waitFor(() => expect(text("login-feedback")).toBe(ru.feedback.sessionChanged));
    expect(sessionStorage.getItem("shop-role")).toBeNull();
    expect(text("identity")).toBe("");
  });

  test("001 AC-9 | a 403 on a top-up signs the tab out and keeps the top-up key for later", async () => {
    const account = serveAccount(accountOf("alice"));
    server.on({ "POST /api/top-ups": json(403, { error: "identity_mismatch" }) });
    const user = renderPage("alice");
    await signedIn(account);
    await user.type(amountField(), "10");
    await user.click(addFunds());
    await waitFor(() => expect(text("login-feedback")).toBe(ru.feedback.sessionChanged));
    expect(sessionStorage.getItem("shop-role")).toBeNull();
    expect(sessionStorage.getItem("shop-intent:alice:top-up:1000")).toBe(keyOf(server.calls("POST /api/top-ups")[0]));
  });

  test("004 UF-1 | signing out returns to the sign-in form and stops showing the account", async () => {
    const account = serveAccount(accountOf("alice", { balanceCents: 500 }));
    server.on({ "POST /logout": json(204) });
    const user = renderPage("alice");
    await signedIn(account);
    await user.click(within(document.querySelector("header")!).getByRole("button", { name: ru.header.signOut }));
    await waitFor(() => expect(byId("login").hidden).toBe(false));
    expect(server.calls("POST /logout")).toHaveLength(1);
    expect(sessionStorage.getItem("shop-role")).toBeNull();
    expect(text("identity")).toBe("");
    expect(document.activeElement).toBe(loginForm().getByLabelText(ru.signIn.username));
  });

  test("004 UF-1 | a failed sign-out keeps the session and says so", async () => {
    const account = serveAccount(accountOf("alice"));
    server.on({ "POST /logout": json(500, { error: "storage_unavailable" }) });
    const user = renderPage("alice");
    await signedIn(account);
    await user.click(within(document.querySelector("header")!).getByRole("button", { name: ru.header.signOut }));
    await waitFor(() => expect(text("refresh-feedback")).toBe(ru.feedback.signOutError));
    expect(sessionStorage.getItem("shop-role")).toBe("alice");
    expect(document.getElementById("login")).toBeNull();
  });

  test("004 UF-6 | a failed refresh says it retries, and the next good poll clears the message", async () => {
    let failing = true;
    server.on({
      "GET /api/account": () => (failing ? json(500, { error: "storage_unavailable" }) : json(200, accountOf("alice"))),
    });
    renderPage("alice");
    await waitFor(() => expect(text("refresh-feedback")).toBe(ru.feedback.refreshError));
    failing = false;
    await waitFor(() => expect(text("refresh-feedback")).toBe(""), { timeout: 3000 });
    expect(text("balance")).toBe(usd(0, "ru"));
  });
});

describe("page changes (005 AC-2, AC-8)", () => {
  const headerLink = () => document.getElementById("header-sign-in");

  test("005 AC-2 AC-8 | the header link opens the sign-in page, and Back shows the storefront", async () => {
    const user = renderPage();
    await user.click(headerLink()!);
    expect(window.location.pathname).toBe("/sign-in");
    expect(document.activeElement).toBe(loginForm().getByLabelText(ru.signIn.username));
    expect(headerLink()).toBeNull();
    window.history.back();
    await waitFor(() => expect(headerLink()).not.toBeNull());
    expect(window.location.pathname).toBe("/");
    expect(document.getElementById("login")).toBeNull();
  });

  test("005 FR-3 | a click with a modifier key is left to the browser", () => {
    renderPage();
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
    // Runs after the page's own handler, and keeps jsdom from trying to navigate.
    let handled = true;
    window.addEventListener("click", (event) => { handled = event.defaultPrevented; event.preventDefault(); }, { once: true });
    headerLink()!.dispatchEvent(click);
    expect(handled).toBe(false);
    expect(window.location.pathname).toBe("/");
  });
});

describe("top-ups (UF-1, 003 AC-6, 002 AC-6, 001 AC-12)", () => {
  test("004 UF-1 | a top-up shows pending, then confirmed when the polled account changes", async () => {
    const account = serveAccount(accountOf("alice"));
    let topUp: TopUp | undefined;
    server.on({
      "POST /api/top-ups": (request) => {
        const { amountCents } = request.body as { amountCents: number };
        topUp = { id: "70000000-0000-4000-8000-000000000001", amountCents, status: "pending", createdAt: CREATED };
        account.topUps = [topUp];
        return json(201, topUp);
      },
    });
    const user = renderPage("alice");
    await signedIn(account);
    await user.type(amountField(), "30");
    await user.click(addFunds());
    await waitFor(() => expect(text("top-up-feedback")).toBe(topUpMessage({ amountCents: 3000, status: "pending" }, "ru")));
    expect(amountField().value).toBe("");
    expect(within(byId("top-ups")).getByText(codeLabel(ru, "pending"))).toBeTruthy();

    // The operator confirms; the next poll shows it without another click.
    account.topUps = [{ ...topUp!, status: "confirmed" }];
    account.balanceCents = 3000;
    await waitFor(() => expect(text("top-up-feedback")).toBe(topUpMessage({ amountCents: 3000, status: "confirmed" }, "ru")),
      { timeout: 3000 });
    expect(text("balance")).toBe(usd(3000, "ru"));
    expect(server.calls("POST /api/top-ups")).toHaveLength(1);
  });

  test("004 UF-1 | a failed top-up is shown as failed", async () => {
    const failed: TopUp = { id: "70000000-0000-4000-8000-000000000002", amountCents: 1500, status: "failed", createdAt: CREATED };
    const account = serveAccount(accountOf("alice", { topUps: [failed] }));
    server.on({ "POST /api/top-ups": json(201, { ...failed }) });
    const user = renderPage("alice");
    await signedIn(account);
    await user.type(amountField(), "15");
    await user.click(addFunds());
    await waitFor(() => expect(text("top-up-feedback")).toBe(topUpMessage(failed, "ru")));
  });

  test("003 AC-6 | invalid amounts send no top-up and show the localized limit message", async () => {
    const account = serveAccount(accountOf("alice"));
    const user = renderPage("alice");
    await signedIn(account);
    for (const value of ["0", "-5", "12abc", "0,001", "10000,01", "1.234"]) {
      await user.clear(amountField());
      await user.type(amountField(), value);
      await user.click(addFunds());
      await waitFor(() => expect(text("top-up-feedback")).toBe(ru.feedback.amountInvalid));
    }
    // An empty field is rejected too.
    await user.clear(amountField());
    await user.click(addFunds());
    expect(text("top-up-feedback")).toBe(ru.feedback.amountInvalid);
    expect(ru.feedback.amountInvalid).toContain(usd(1_000_000, "ru"));
    expect(server.calls("POST /api/top-ups")).toEqual([]);
  });

  test("003 AC-6 | a comma or a dot amount is sent as exact cents", async () => {
    const account = serveAccount(accountOf("alice"));
    server.on({
      "POST /api/top-ups": (request) => json(201, {
        id: crypto.randomUUID(), amountCents: (request.body as { amountCents: number }).amountCents, status: "pending",
        createdAt: CREATED,
      }),
    });
    const user = renderPage("alice");
    await signedIn(account);
    for (const value of ["25,50", "25.50", "10000"]) {
      // A form reset bypasses user-event's own record of the field, so it is cleared first.
      await user.clear(amountField());
      await user.type(amountField(), value);
      await user.click(addFunds());
      await waitFor(() => expect(amountField().value).toBe(""));
    }
    const sent = server.calls("POST /api/top-ups");
    expect(sent.map((request) => request.body)).toEqual([{ amountCents: 2550 }, { amountCents: 2550 }, { amountCents: 1_000_000 }]);
    // The first 2550 was confirmed as sent, so the second one is a new intent with a new key.
    expect(keyOf(sent[1])).not.toBe(keyOf(sent[0]));
  });

  test("002 AC-6 | a quick amount fills the field and sends nothing", async () => {
    const account = serveAccount(accountOf("alice"));
    const user = renderPage("alice");
    await signedIn(account);
    const requestsBefore = server.requests.length;
    await user.click(topUpForm().getByRole("button", { name: ru.account.quickAmount(50) }));
    expect(amountField().value).toBe(ru.account.quickFill(50));
    await user.click(topUpForm().getByRole("button", { name: ru.account.quickAmount(25) }));
    expect(amountField().value).toBe(ru.account.quickFill(25));
    expect(server.calls("POST /api/top-ups")).toEqual([]);
    expect(server.requests.slice(requestsBefore).every((request) => request.method === "GET")).toBe(true);
  });

  test("001 AC-12 | a lost top-up reply, then a retry sends the same Idempotency-Key", async () => {
    const account = serveAccount(accountOf("alice"));
    let replies = 0;
    server.on({
      "POST /api/top-ups": () => {
        replies++;
        if (replies === 1) lost();
        return json(200, { id: "70000000-0000-4000-8000-000000000003", amountCents: 4000, status: "pending", createdAt: CREATED });
      },
    });
    const user = renderPage("alice");
    await signedIn(account);
    await user.type(amountField(), "40");
    await user.click(addFunds());
    await waitFor(() => expect(text("top-up-feedback")).toBe(ru.feedback.unknownOutcome));
    // The field keeps the amount, so the shopper submits the same request again.
    expect(amountField().value).toBe("40");
    await user.click(addFunds());
    await waitFor(() => expect(text("top-up-feedback")).toBe(topUpMessage({ amountCents: 4000, status: "pending" }, "ru")));
    const [first, second] = server.calls("POST /api/top-ups");
    expect(keyOf(first)).toMatch(/^[0-9a-f-]{36}$/);
    expect(keyOf(second)).toBe(keyOf(first));
    expect(sessionStorage.getItem("shop-intent:alice:top-up:4000")).toBeNull();
  });

  test("004 UF-1 | a rejected top-up shows the server's reason", async () => {
    const account = serveAccount(accountOf("alice"));
    server.on({ "POST /api/top-ups": json(409, { error: "key_conflict" }) });
    const user = renderPage("alice");
    await signedIn(account);
    await user.type(amountField(), "5");
    await user.click(addFunds());
    await waitFor(() => expect(text("top-up-feedback")).toBe(ru.errors.key_conflict));
  });

  test("004 UF-1 | the add-funds button is disabled while a top-up is on its way", async () => {
    const account = serveAccount(accountOf("alice"));
    server.on({ "POST /api/top-ups": () => pending() });
    const user = renderPage("alice");
    await signedIn(account);
    await user.type(amountField(), "5");
    await user.click(addFunds());
    await waitFor(() => expect(addFunds()).toHaveProperty("disabled", true));
    expect(server.calls("POST /api/top-ups")).toHaveLength(1);
  });
});

describe("paying orders (UF-5, 002 AC-5)", () => {
  test("004 UF-5 | paying an order from the balance succeeds", async () => {
    const account = serveAccount(accountOf("alice", { balanceCents: 10000, orders: [order(ORDER_A, 8000)] }));
    server.on({
      [`POST /api/orders/${ORDER_A}/pay`]: () => {
        const paid = attempt(ORDER_A, "paid");
        account.balanceCents = 2000;
        account.orders = [order(ORDER_A, 8000, "paid")];
        account.attempts = [paid];
        return json(200, paid);
      },
    });
    const user = renderPage("alice");
    await signedIn(account);
    await user.click(ordersTable().getByRole("button", { name: ru.account.pay(8000) }));
    await waitFor(() => expect(text("order-feedback")).toBe(ru.feedback.orderPaid));
    await waitFor(() => expect(text("balance")).toBe(usd(2000, "ru")));
    const [payment] = server.calls(`POST /api/orders/${ORDER_A}/pay`);
    expect(payment?.body).toEqual({});
    expect(keyOf(payment)).toMatch(/^[0-9a-f-]{36}$/);
    expect(ordersTable().queryByRole("button")).toBeNull();
    expect(ordersTable().getByText(codeLabel(ru, "paid"))).toBeTruthy();
  });

  test("004 UF-5 | insufficient funds leaves the order retryable; after a top-up a retry with a new key succeeds", async () => {
    const account = serveAccount(accountOf("alice", { balanceCents: 5000, orders: [order(ORDER_A, 8000)] }));
    server.on({
      [`POST /api/orders/${ORDER_A}/pay`]: () => {
        if (account.balanceCents < 8000) return json(409, attempt(ORDER_A, "insufficient_funds"));
        account.balanceCents -= 8000;
        account.orders = [order(ORDER_A, 8000, "paid")];
        return json(200, attempt(ORDER_A, "paid"));
      },
      "POST /api/top-ups": (request) => {
        const { amountCents } = request.body as { amountCents: number };
        account.balanceCents += amountCents;
        return json(201, { id: "70000000-0000-4000-8000-000000000004", amountCents, status: "confirmed", createdAt: CREATED });
      },
    });
    const user = renderPage("alice");
    await signedIn(account);
    await user.click(ordersTable().getByRole("button", { name: ru.account.pay(8000) }));
    await waitFor(() => expect(text("order-feedback")).toBe(ru.feedback.insufficientFunds(3000)));
    // Still payable, with the normal wording: the rejection is a known outcome.
    const retry = ordersTable().getByRole("button", { name: ru.account.pay(8000) });
    expect(retry).toHaveProperty("disabled", false);

    await user.type(amountField(), "30");
    await user.click(addFunds());
    await waitFor(() => expect(text("balance")).toBe(usd(8000, "ru")));

    await user.click(ordersTable().getByRole("button", { name: ru.account.pay(8000) }));
    await waitFor(() => expect(text("order-feedback")).toBe(ru.feedback.orderPaid));
    const [first, second] = server.calls(`POST /api/orders/${ORDER_A}/pay`);
    expect(keyOf(second)).toBeDefined();
    expect(keyOf(second)).not.toBe(keyOf(first));
  });

  test("004 UF-5 | an order that is already paid says so", async () => {
    const account = serveAccount(accountOf("alice", { balanceCents: 9000, orders: [order(ORDER_B, 8000)] }));
    server.on({ [`POST /api/orders/${ORDER_B}/pay`]: json(409, attempt(ORDER_B, "already_paid")) });
    const user = renderPage("alice");
    await signedIn(account);
    await user.click(ordersTable().getByRole("button", { name: ru.account.pay(8000) }));
    await waitFor(() => expect(text("order-feedback")).toBe(ru.errors.already_paid));
  });

  test("001 AC-12 | a lost payment reply offers a retry that sends the same key", async () => {
    const account = serveAccount(accountOf("alice", { balanceCents: 9000, orders: [order(ORDER_A, 8000)] }));
    let calls = 0;
    server.on({
      [`POST /api/orders/${ORDER_A}/pay`]: () => {
        calls++;
        if (calls === 1) lost();
        account.orders = [order(ORDER_A, 8000, "paid")];
        return json(200, attempt(ORDER_A, "paid"));
      },
    });
    const user = renderPage("alice");
    await signedIn(account);
    await user.click(ordersTable().getByRole("button", { name: ru.account.pay(8000) }));
    await waitFor(() => expect(text("order-feedback")).toBe(ru.feedback.unknownOutcome));
    await user.click(await ordersTable().findByRole("button", { name: ru.account.retryPay }));
    await waitFor(() => expect(text("order-feedback")).toBe(ru.feedback.orderPaid));
    const [first, second] = server.calls(`POST /api/orders/${ORDER_A}/pay`);
    expect(keyOf(second)).toBe(keyOf(first));
    await waitFor(() => expect(ordersTable().queryByRole("button")).toBeNull());
  });

  test("002 AC-5 | order rows show the product name and the order's own price", async () => {
    const other = "9a8b7c6d-0000-4000-8000-00000000abcd";
    const account = serveAccount(accountOf("alice", {
      balanceCents: 100, orders: [order(ORDER_A, 12345), order(other, 777, "paid")],
    }));
    renderPage("alice");
    await signedIn(account);
    const rows = within(byId("orders")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    const first = rows[0]!.textContent ?? "";
    expect(first).toContain(productName(productById("arc-studio")!, "ru"));
    expect(first).toContain(ORDER_A);
    expect(first).toContain(usd(12345, "ru"));
    // The catalog price of the product is not what the order costs.
    expect(first).not.toContain(usd(8000, "ru"));
    const second = rows[1]!.textContent ?? "";
    expect(second).toContain(productName(productForOrder(other), "ru"));
    expect(second).toContain(usd(777, "ru"));
    expect(within(rows[1]!).queryByRole("button")).toBeNull();
  });

  test("002 AC-5 | a shopper with no orders sees the empty note with a link to the catalog", async () => {
    const account = serveAccount(accountOf("alice"));
    renderPage("alice");
    await signedIn(account);
    expect(within(byId("orders")).getByRole("link", { name: ru.account.ordersEmptyLink }).getAttribute("href")).toBe("#catalog");
    expect(text("top-ups")).toBe(ru.noRecords);
  });
});

describe("balance and history (UF-6)", () => {
  test("004 UF-6 | the balance shows in the header and the wallet, and history shows signs and sources", async () => {
    const run = "50000000-0000-4000-8000-000000000001";
    const topUpId = "70000000-0000-4000-8000-000000000009";
    const entries: Entry[] = [
      { id: "e0000000-0000-4000-8000-000000000001", deltaCents: 5000, source: "notification", topUpId, createdAt: CREATED },
      { id: "e0000000-0000-4000-8000-000000000002", deltaCents: 2500, source: "reconciliation", topUpId, runId: run, createdAt: CREATED },
      { id: "e0000000-0000-4000-8000-000000000003", deltaCents: -8000, source: "order", orderId: ORDER_A, createdAt: CREATED },
    ];
    const account = serveAccount(accountOf("alice", {
      // 1000 from before the listed entries.
      balanceCents: 1000 + 5000 + 2500 - 8000,
      entries,
      attempts: [{ ...attempt(ORDER_A, "paid"), id: "a0000000-0000-4000-8000-000000000001" }],
    }));
    renderPage("alice");
    await signedIn(account);
    expect(byId("wallet-chip").textContent).toContain(usd(500, "ru"));
    expect(text("balance")).toBe(usd(500, "ru"));

    const rows = within(byId("entries")).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell")[1]?.textContent)).toEqual([
      signed(5000, "ru"), signed(2500, "ru"), signed(-8000, "ru"),
    ]);
    expect(signed(5000, "ru").startsWith("+")).toBe(true);
    expect(rows.map((row) => within(row).getAllByRole("cell")[2]?.textContent)).toEqual([
      codeLabel(ru, "notification"), codeLabel(ru, "reconciliation"), codeLabel(ru, "order"),
    ]);
    // The reconciliation credit names its run; the order debit names its product.
    expect(rows[1]!.textContent).toContain(run);
    expect(rows[2]!.textContent).toContain(productName(productForOrder(ORDER_A), "ru"));
    expect(text("attempts")).toContain(codeLabel(ru, "paid"));
    expect(text("entries")).toContain("2026-12-20 10:15:30 UTC");
  });

  test("004 UF-9 | switching to English rewords the shopper's page and feedback", async () => {
    const account = serveAccount(accountOf("alice", { balanceCents: 2550 }));
    const user = renderPage("alice");
    await signedIn(account);
    await user.click(addFunds());
    expect(text("top-up-feedback")).toBe(ru.feedback.amountInvalid);
    await user.click(within(document.querySelector("header")!).getByRole("button", { name: "EN" }));
    expect(text("top-up-feedback")).toBe(en.feedback.amountInvalid);
    expect(text("balance")).toBe(usd(2550, "en"));
    expect(topUpForm().getByRole("button", { name: en.account.addFunds })).toBeTruthy();
    expect(localStorage.getItem("ui-lang")).toBe("en");
  });
});
