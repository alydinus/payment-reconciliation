"use strict";

const byId = (id) => document.getElementById(id);
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usd = (cents) => money.format(cents / 100);
const signed = (cents) => cents > 0 ? "+" + usd(cents) : usd(cents);
const label = (value) => (value || "").replaceAll("_", " ");
const intentStorageKey = (intent) => "shop-intent:" + role + ":" + intent;
let role;
let refreshVersion = 0;
let currentSnapshot;
let latestTopUp;
let knownBalance;
const paying = new Set();

function element(tag, content) {
  const node = document.createElement(tag);
  node.textContent = content ?? "";
  return node;
}

function timestamp(value) {
  if (!value) return "";
  const time = element("time", new Date(value).toISOString().slice(0, 19).replace("T", " ") + " UTC");
  time.dateTime = value;
  return time;
}

// Show both ends of an ID but keep all of it in the text for copying and screen readers.
function reference(id) {
  if (!id) return "";
  const node = element("span");
  const middle = element("span", id.slice(8, -4));
  node.className = "id";
  node.title = id;
  middle.className = "id-middle";
  node.append(id.slice(0, 8), middle, id.slice(-4));
  return node;
}

function sentence(value) {
  const text = label(value);
  return text.charAt(0).toUpperCase() + text.slice(1) + ".";
}

function topUpMessage({ amountCents, status }) {
  return "Top-up of " + usd(amountCents) + (status === "failed" ? " has " : " is ") + label(status) + ".";
}

function status(value) {
  const badge = element("span", label(value));
  badge.classList.add("status", "status-" + value);
  return badge;
}

function table(container, headings, rows) {
  if (!rows.length) {
    container.replaceChildren(element("p", "No records yet."));
    return;
  }
  container.classList.add("table-wrap");
  // Phones restyle rows as cards, so state the table roles explicitly.
  const grid = element("table");
  grid.role = "table";
  const head = grid.createTHead().insertRow();
  head.role = "row";
  for (const heading of headings) {
    const cell = element("th", heading);
    cell.scope = "col";
    cell.role = "columnheader";
    head.append(cell);
  }
  const body = grid.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    line.role = "row";
    for (const [index, value] of row.entries()) {
      const cell = line.insertCell();
      cell.role = "cell";
      cell.dataset.label = headings[index];
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value ?? "";
    }
  }
  const focused = container.contains(document.activeElement) && document.activeElement.dataset.key;
  container.replaceChildren(grid);
  if (focused) focusKey(container, focused);
}

function focusKey(container, key) {
  container.querySelector('[data-key="' + CSS.escape(key) + '"]')?.focus({ preventScroll: true });
}

async function request(path, body, key) {
  const headers = {};
  const expectedRole = path.startsWith("/api/") ? role : null;
  if (expectedRole) headers["X-Shop-User"] = expectedRole;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (key) headers["Idempotency-Key"] = key;
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(7000),
  });
  const data = response.status === 204 ? {} : await response.json();
  if (expectedRole && expectedRole === role && (
    response.status === 401 || response.status === 403 ||
    (path === "/api/account" && response.ok && data.username !== expectedRole)
  )) {
    showRole(null);
    sessionStorage.removeItem("shop-role");
    byId("login-feedback").textContent = "Your session changed. Sign in to continue.";
    ++refreshVersion;
  }
  return { response, data };
}

function showRole(nextRole) {
  role = nextRole;
  currentSnapshot = undefined;
  latestTopUp = undefined;
  knownBalance = undefined;
  for (const id of ["balance", "top-ups", "orders", "attempts", "entries", "runs", "runs-note", "notification-issues",
    "top-up-feedback", "order-feedback", "run-feedback", "refresh-feedback"]) {
    byId(id).replaceChildren();
  }
  byId("login").hidden = Boolean(role);
  byId("account").hidden = !role || role === "admin";
  byId("operator").hidden = role !== "admin";
  byId("sign-out").hidden = !role;
  byId("identity").textContent = role ? "Signed in as " + role : "";
}

function entryRows(entries) {
  return (entries || []).map((item) => [
    reference(item.id), signed(item.deltaCents), label(item.source), reference(item.topUpId || item.orderId),
    reference(item.runId), timestamp(item.createdAt),
  ]);
}

function renderAccount(data) {
  knownBalance = data.balanceCents;
  byId("balance").textContent = usd(data.balanceCents);
  const topUp = (data.topUps || []).find((item) => item.id === latestTopUp);
  if (topUp) byId("top-up-feedback").textContent = topUpMessage(topUp);
  table(byId("top-ups"), ["Top-up ID", "Amount", "Status", "Created"],
    (data.topUps || []).map((item) => [reference(item.id), usd(item.amountCents), status(item.status), timestamp(item.createdAt)]));
  table(byId("orders"), ["Order ID", "Price", "Status", "Created", "Payment"],
    (data.orders || []).map((item) => {
      let action;
      const retry = sessionStorage.getItem(intentStorageKey(item.id));
      if (item.status === "unpaid" || retry) {
        action = element("button", retry ? "Retry payment request" : "Pay " + usd(item.amountCents));
        action.dataset.key = item.id;
        action.disabled = paying.has(item.id);
        action.addEventListener("click", () => payOrder(item, action));
      }
      return [reference(item.id), usd(item.amountCents), status(item.status), timestamp(item.createdAt), action];
    }));
  table(byId("attempts"), ["Attempt ID", "Order ID", "Outcome", "Created"],
    (data.attempts || []).map((item) => [reference(item.id), reference(item.orderId), status(item.error || item.status), timestamp(item.createdAt)]));
  table(byId("entries"), ["Entry ID", "Change", "Source", "Payment or order ID", "Run ID", "Created"], entryRows(data.entries));
}

function renderRuns(data) {
  table(byId("notification-issues"), ["Reason", "Top-up ID", "Operator payment ID", "Received"],
    (data.notificationIssues || []).map((item) => [label(item.reason), reference(item.shopRef), reference(item.paymentId), timestamp(item.createdAt)]));
  const articles = (data.runs || []).map((run) => {
    const article = element("article");
    const recovered = run.recovered || [];
    const timing = element("p");
    timing.append("Started ", timestamp(run.startedAt));
    if (run.finishedAt) timing.append(" · Finished ", timestamp(run.finishedAt));
    article.append(
      element("h3", label(run.status) + " · " + run.id),
      timing,
      element("p", (run.scanned ?? 0) + " scanned · " + recovered.length + " recovered · " +
        (run.duplicates ?? 0) + " already processed"),
    );
    if (run.error) article.append(element("p", label(run.error)));
    if (recovered.length) {
      const entries = element("div");
      table(entries, ["Entry ID", "Change", "Source", "Top-up ID", "Run ID", "Created", "Operator payment ID"],
        entryRows(recovered).map((row, index) => [...row, reference(recovered[index].paymentId)]));
      article.append(entries);
    }
    for (const issue of run.discrepancies || []) {
      article.append(element("p", [issue.code || issue.reason, issue.shopRef || issue.paymentId, issue.createdAt].filter(Boolean).join(" · ")));
    }
    return article;
  });
  const hidden = (data.totalRuns || 0) - articles.length;
  byId("runs-note").textContent = hidden > 0 ? "Showing " + articles.length + " of " + data.totalRuns +
    " runs: the latest, plus recent ones that recovered credits or had problems." : "";
  byId("runs").replaceChildren(...(articles.length ? articles : [element("p", "No runs yet.")]));
}

async function refresh() {
  if (!role) return;
  const version = ++refreshVersion;
  try {
    const { response, data } = await request(role === "admin" ? "/api/reconciliations" : "/api/account");
    if (version !== refreshVersion) return;
    if (!response.ok) throw new Error("Refresh failed");
    const snapshot = JSON.stringify(data);
    if (snapshot !== currentSnapshot) {
      if (role === "admin") renderRuns(data);
      else renderAccount(data);
      currentSnapshot = snapshot;
    }
    byId("refresh-feedback").textContent = "";
  } catch {
    if (version === refreshVersion) byId("refresh-feedback").textContent = "Could not refresh. Retrying shortly.";
  }
}

byId("login").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form));
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const { response } = await request("/login", values);
    if (!response.ok) {
      byId("login-feedback").textContent = "Sign-in failed.";
      return;
    }
    form.reset();
    byId("login-feedback").textContent = "";
    sessionStorage.setItem("shop-role", values.username);
    showRole(values.username);
    await refresh();
  } catch {
    byId("login-feedback").textContent = "Could not sign in. Please try again.";
  } finally {
    button.disabled = false;
  }
});

byId("sign-out").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const { response } = await request("/logout", {});
    if (!response.ok) throw new Error("Sign-out failed");
    ++refreshVersion;
    sessionStorage.removeItem("shop-role");
    showRole(null);
    byId("login").elements.username.focus();
  } catch {
    byId("refresh-feedback").textContent = "Could not sign out. Please try again.";
  } finally {
    button.disabled = false;
  }
});

async function submitIntent(path, body, intent, feedback) {
  const storageKey = intentStorageKey(intent);
  const key = sessionStorage.getItem(storageKey) || crypto.randomUUID();
  sessionStorage.setItem(storageKey, key);
  try {
    const result = await request(path, body, key);
    if (result.response.status >= 500) throw new Error("Ambiguous outcome");
    if (result.response.status === 401 || result.response.status === 403) return null;
    sessionStorage.removeItem(storageKey);
    return result;
  } catch {
    feedback.textContent = "Could not confirm the outcome. Submit the same request to retry safely.";
    return null;
  }
}

byId("top-up").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const amount = form.elements.amount.value.trim();
  const feedback = byId("top-up-feedback");
  const match = /^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(amount);
  latestTopUp = undefined;
  const cents = match ? Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0")) : 0;
  if (cents < 1 || cents > 1000000) {
    feedback.textContent = "Enter an amount from $0.01 to $10,000.00 with up to two decimal places.";
    return;
  }
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const result = await submitIntent("/api/top-ups", { amountCents: cents }, "top-up:" + cents, feedback);
    if (result) {
      feedback.textContent = result.response.ok ? topUpMessage(result.data) : sentence(result.data.error);
      if (result.response.ok) {
        form.reset();
        latestTopUp = result.data.id;
        currentSnapshot = undefined;
      }
    }
    await refresh();
  } finally {
    button.disabled = false;
  }
});

async function payOrder(order, button) {
  const focused = document.activeElement === button;
  paying.add(order.id);
  button.disabled = true;
  const feedback = byId("order-feedback");
  let outcome;
  try {
    const result = await submitIntent("/api/orders/" + encodeURIComponent(order.id) + "/pay", {}, order.id, feedback);
    if (result) {
      outcome = result.data.error || result.data.status;
      feedback.textContent = result.response.ok ? "Order paid." : sentence(outcome);
    }
  } finally {
    paying.delete(order.id);
    button.disabled = false;
    currentSnapshot = undefined;
    await refresh();
    if (outcome === "insufficient_funds" && knownBalance < order.amountCents) {
      feedback.textContent = "Insufficient funds. Add " + usd(order.amountCents - knownBalance) + " to pay for this order.";
    }
    if (focused && document.activeElement === document.body) focusKey(byId("orders"), order.id);
  }
}

byId("reconcile").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const feedback = byId("run-feedback");
  button.disabled = true;
  try {
    const { response, data } = await request("/api/reconciliations", {});
    feedback.textContent = response.ok ? "Run started · " + data.id : label(data.error) + (data.id ? " · " + data.id : "");
    await refresh();
  } catch {
    feedback.textContent = "Could not confirm reconciliation started. Check the run history.";
  } finally {
    button.disabled = false;
  }
});

showRole(sessionStorage.getItem("shop-role"));
if (role) refresh();
async function poll() {
  if (role) await refresh();
  setTimeout(poll, 1000);
}
setTimeout(poll, 1000);
