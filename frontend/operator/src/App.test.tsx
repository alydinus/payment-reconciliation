// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { describe, expect, test } from "vitest";
import { LANG_KEY, money, type Lang } from "../../shared/src/i18n";
import { json, lost, useFakeServer, type FakeReply } from "../../test/fakeServer";
import { App } from "./App";
import { LangProvider } from "./lang";
import { MESSAGES, OPERATOR_CODES, codeLabel, type Messages } from "./messages";

const server = useFakeServer();

const LANGS: readonly Lang[] = ["ru", "en"];
const PENDING_REF = "11111111-1111-4111-8111-111111111111";
const CONFIRMED_REF = "22222222-2222-4222-8222-222222222222";
const FAILED_REF = "33333333-3333-4333-8333-333333333333";

interface Row { shopRef: string; paymentId: string; amountCents: number; status: string; delivery?: string; updatedAt: string }

const row = (shopRef: string, status: string, amountCents: number, delivery?: string): Row => ({
  shopRef, paymentId: "pay_" + shopRef.slice(0, 4), amountCents, status, updatedAt: "2026-12-23T10:00:00Z",
  ...(delivery === undefined ? {} : { delivery }),
});

const RECORDS: Row[] = [
  row(PENDING_REF, "pending", 8000),
  row(CONFIRMED_REF, "confirmed", 2500, "immediate"),
  row(FAILED_REF, "failed", 1, "withheld"),
  row("44444444-4444-4444-8444-444444444444", "confirmed", 120, "dropped"),
  row("55555555-5555-4555-8555-555555555555", "refunded", 999, "replay"),
];

const overview = (payments: Row[] = RECORDS, mode = "auto"): FakeReply => json(200, { payments, mode });
const signedOut = json(401, { error: "unauthorized" });

/** The tree main.tsx renders, in the given language. */
function renderPage(lang: Lang = "ru") {
  localStorage.setItem(LANG_KEY, lang);
  const user = userEvent.setup();
  const { unmount } = render(<StrictMode><LangProvider><App /></LangProvider></StrictMode>);
  return { user, t: MESSAGES[lang], unmount };
}

const feedback = () => screen.getByRole("status");
const expectFeedback = (text: string) => waitFor(() => expect(feedback().textContent).toBe(text));
const form = (id: string) => document.getElementById(id) as HTMLFormElement;
const controls = () => document.getElementById("controls") as HTMLElement;
const select = (name: string) => document.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;

/** Renders signed in, and waits until the records are on the page. */
async function renderSignedIn(lang: Lang = "ru", payments: Row[] = RECORDS, mode = "auto") {
  server.on({ "GET /demo/payments": overview(payments, mode) });
  const page = renderPage(lang);
  await waitFor(() => expect(controls().hidden).toBe(false));
  return page;
}

/** The value of the KPI tile with this title. */
function kpi(title: string): string | null {
  const dt = screen.getAllByText(title, { selector: "dt" });
  expect(dt).toHaveLength(1);
  return dt[0]!.nextElementSibling!.textContent;
}

describe("004 UF-8 | operator sign-in", () => {
  test("004 UF-8 | signed out, the page shows the sign-in form with no error and no controls", async () => {
    server.on({ "GET /demo/payments": signedOut });
    const { t } = renderPage();
    await waitFor(() => expect(server.calls("GET /demo/payments").length).toBeGreaterThan(0));
    expect(form("login").hidden).toBe(false);
    expect(controls().hidden).toBe(true);
    expect(screen.getByRole("heading", { name: t.signInHeading })).toBeTruthy();
    expect(screen.queryByRole("button", { name: t.refresh })).toBeNull();
    expect(feedback().textContent).toBe("");
  });

  test.each(LANGS)("004 UF-8 | a successful sign-in posts the credentials and shows the records (%s)", async (lang) => {
    let session = false;
    server.on({
      "GET /demo/payments": () => (session ? overview() : signedOut),
      "POST /login": () => {
        session = true;
        return json(204);
      },
    });
    const { user, t } = renderPage(lang);
    await waitFor(() => expect(server.calls("GET /demo/payments").length).toBeGreaterThan(0));
    const before = server.calls("GET /demo/payments").length;

    await user.type(screen.getByLabelText(t.password), "s3cret");
    await user.click(screen.getByRole("button", { name: t.signIn }));

    await waitFor(() => expect(controls().hidden).toBe(false));
    const [login] = server.calls("POST /login");
    expect(server.calls("POST /login")).toHaveLength(1);
    expect(login?.body).toEqual({ username: "admin", password: "s3cret" });
    expect(login?.headers["content-type"]).toBe("application/json");
    expect(server.calls("GET /demo/payments").length).toBeGreaterThan(before);
    expect(form("login").hidden).toBe(true);
    // The form is reset, so the password does not stay in the page.
    expect((screen.getByLabelText(t.password, { selector: "input" }) as HTMLInputElement).value).toBe("");
    expect(feedback().textContent).toBe("");
    expect(screen.getByRole("button", { name: t.refresh })).toBeTruthy();
  });

  test.each(LANGS)("004 UF-8 | a failed sign-in shows the translated error and keeps the form (%s)", async (lang) => {
    server.on({ "GET /demo/payments": signedOut, "POST /login": signedOut });
    const { user, t } = renderPage(lang);
    await user.clear(screen.getByLabelText(t.username));
    await user.type(screen.getByLabelText(t.username), "mallory");
    await user.type(screen.getByLabelText(t.password), "wrong");
    await user.click(screen.getByRole("button", { name: t.signIn }));

    await expectFeedback(t.errors.unauthorized!);
    expect(server.calls("POST /login")[0]?.body).toEqual({ username: "mallory", password: "wrong" });
    expect(form("login").hidden).toBe(false);
    expect(controls().hidden).toBe(true);
  });

  test("004 UF-8 | a load failure other than a missing session is shown translated", async () => {
    server.on({ "GET /demo/payments": json(503, { error: "storage_unavailable" }) });
    const { t } = renderPage();
    await expectFeedback(t.errors.storage_unavailable!);
    expect(form("login").hidden).toBe(false);
  });

  test("004 UF-8 | a 401 after sign-in asks to sign in again, and the next load is signed out", async () => {
    const { user, t, unmount } = await renderSignedIn("en");
    server.on({ "GET /demo/payments": signedOut });
    await user.click(screen.getByRole("button", { name: t.refresh }));
    await expectFeedback(t.errors.unauthorized!);

    // A reload with the expired session lands on the sign-in form, without an error.
    unmount();
    const reads = server.calls("GET /demo/payments").length;
    renderPage("en");
    await waitFor(() => expect(server.calls("GET /demo/payments").length).toBeGreaterThan(reads));
    await waitFor(() => expect(form("login").hidden).toBe(false));
    expect(controls().hidden).toBe(true);
    expect(feedback().textContent).toBe("");
  });
});

describe("004 UF-8 | operator records", () => {
  test.each(LANGS)("004 UF-8 002 AC-10 | the records table shows every payment and the counts match the records (%s)", async (lang) => {
    const { t } = await renderSignedIn(lang);
    expect(screen.getByText("Ledgerline")).toBeTruthy();
    expect(kpi(t.allPayments)).toBe(String(RECORDS.length));
    for (const status of OPERATOR_CODES.statuses) {
      expect(kpi(t.statusTitles[status])).toBe(String(RECORDS.filter((record) => record.status === status).length));
    }

    const table = within(document.getElementById("records")!);
    const rows = table.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(RECORDS.length);
    RECORDS.forEach((record, index) => {
      const cells = within(rows[index]!).getAllByRole("cell");
      expect(within(cells[0]!).getByRole("button").textContent).toBe(record.shopRef);
      expect(cells[1]!.textContent).toBe(record.paymentId);
      expect(cells[2]!.querySelector(".usd")!.textContent).toBe(money(lang).format(record.amountCents / 100));
      expect(cells[2]!.querySelector(".cents")!.textContent).toBe(record.amountCents + t.cents(record.amountCents));
      const pill = cells[3]!.querySelector(".pill")!;
      expect(pill.textContent).toBe(codeLabel(t, record.status));
      expect(pill.className).toBe("pill pill-" + (record.status === "refunded" ? "other" : record.status));
      expect(cells[4]!.textContent).toBe(record.delivery === undefined ? "" : codeLabel(t, record.delivery));
      expect(cells[5]!.textContent).toBe(record.updatedAt);
    });
    // An unknown status or delivery is shown raw, in both languages.
    expect(rows[4]!.querySelector(".pill")!.textContent).toBe("refunded");
    expect(screen.queryByText(t.empty)).toBeNull();
  });

  test("004 UF-8 | no records shows the empty note and zero counts", async () => {
    const { t } = await renderSignedIn("ru", []);
    expect(screen.getByText(t.empty)).toBeTruthy();
    expect(kpi(t.allPayments)).toBe("0");
    for (const status of OPERATOR_CODES.statuses) expect(kpi(t.statusTitles[status])).toBe("0");
  });

  test("004 UF-8 | refresh reads the records again and shows new ones", async () => {
    const { user, t } = await renderSignedIn("en", RECORDS.slice(0, 1));
    expect(kpi(t.allPayments)).toBe("1");
    server.on({ "GET /demo/payments": overview(RECORDS) });
    const before = server.calls("GET /demo/payments").length;
    await user.click(screen.getByRole("button", { name: t.refresh }));
    await waitFor(() => expect(kpi(t.allPayments)).toBe(String(RECORDS.length)));
    expect(server.calls("GET /demo/payments")).toHaveLength(before + 1);
  });

  test("004 UF-8 | a lost refresh reply is reported and keeps the records", async () => {
    const { user, t } = await renderSignedIn("en");
    server.on({ "GET /demo/payments": lost });
    await user.click(screen.getByRole("button", { name: t.refresh }));
    await expectFeedback("Failed to fetch");
    expect(kpi(t.allPayments)).toBe(String(RECORDS.length));
  });
});

describe.each(LANGS)("004 UF-8 003 FR-10 | operator mode (%s)", (lang) => {
  test("004 UF-8 003 FR-10 | the mode options are translated but keep the server values", async () => {
    const t = MESSAGES[lang];
    await renderSignedIn(lang, RECORDS, "manual");
    const options = Array.from(select("mode").options);
    expect(options.map((option) => option.value)).toEqual([...OPERATOR_CODES.modes]);
    expect(options.map((option) => option.textContent)).toEqual(OPERATOR_CODES.modes.map((mode) => codeLabel(t, mode)));
    // The page shows the mode the server reported.
    expect(select("mode").value).toBe("manual");
  });

  test.each(OPERATOR_CODES.modes)("004 UF-8 003 FR-10 | setting the mode sends exactly %s", async (mode) => {
    const t: Messages = MESSAGES[lang];
    const other = mode === "auto" ? "manual" : "auto";
    const { user } = await renderSignedIn(lang, RECORDS, other);
    server.on({ "POST /demo/mode": json(200, { Mode: mode }) });

    await user.selectOptions(select("mode"), codeLabel(t, mode));
    await user.click(screen.getByRole("button", { name: t.setMode }));

    await expectFeedback(t.modeSet(codeLabel(t, mode)));
    const calls = server.calls("POST /demo/mode");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({ mode });
    expect(calls[0]?.headers["content-type"]).toBe("application/json");
  });
});

/** Every decision the form can send: a final status with each delivery, and a replay with no status. */
const DECISIONS: { status?: string; delivery: string }[] = [
  ...["confirmed", "failed"].flatMap((status) =>
    OPERATOR_CODES.delivery.filter((delivery) => delivery !== "replay").map((delivery) => ({ status, delivery }))),
  { delivery: "replay" },
];

describe.each(LANGS)("004 UF-8 003 FR-10 | operator decision (%s)", (lang) => {
  const t: Messages = MESSAGES[lang];

  test("004 UF-8 003 FR-10 | the status and delivery options are translated but keep the server values", async () => {
    await renderSignedIn(lang);
    expect(Array.from(select("status").options).map((option) => [option.value, option.textContent]))
      .toEqual(["confirmed", "failed"].map((status) => [status, codeLabel(t, status)]));
    expect(Array.from(select("delivery").options).map((option) => [option.value, option.textContent]))
      .toEqual(OPERATOR_CODES.delivery.map((delivery) => [delivery, codeLabel(t, delivery)]));
  });

  test.each(DECISIONS)("004 UF-8 | a decision sends the chosen status and delivery: $status $delivery", async ({ status, delivery }) => {
    const { user } = await renderSignedIn(lang);
    const route = "POST /demo/payments/" + PENDING_REF;
    server.on({ [route]: json(200, row(PENDING_REF, status ?? "pending", 8000, delivery)) });
    await user.click(screen.getByRole("button", { name: PENDING_REF }));
    expect((screen.getByLabelText(t.shopRef) as HTMLInputElement).value).toBe(PENDING_REF);

    await user.selectOptions(select("delivery"), codeLabel(t, delivery));
    if (status === undefined) {
      // A replay repeats the existing outcome, so there is no status to choose.
      expect(select("status").disabled).toBe(true);
    } else {
      expect(select("status").disabled).toBe(false);
      await user.selectOptions(select("status"), codeLabel(t, status));
    }
    const reads = server.calls("GET /demo/payments").length;
    await user.click(screen.getByRole("button", { name: t.apply }));

    await expectFeedback(t.paymentUpdated);
    const calls = server.calls(route);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual(status === undefined ? { delivery } : { status, delivery });
    expect(calls[0]?.headers["content-type"]).toBe("application/json");
    // The records are read again after the decision.
    expect(server.calls("GET /demo/payments")).toHaveLength(reads + 1);
  });
});

describe("004 UF-8 | operator decision form", () => {
  test("004 UF-8 | picking a record fills the form for its status", async () => {
    const { user } = await renderSignedIn("en");
    const pick = async (shopRef: string) => {
      await user.click(screen.getByRole("button", { name: shopRef }));
      return [select("status").value, select("delivery").value, select("status").disabled];
    };
    expect(await pick(PENDING_REF)).toEqual(["confirmed", "immediate", false]);
    expect(await pick(CONFIRMED_REF)).toEqual(["confirmed", "replay", true]);
    expect(await pick(FAILED_REF)).toEqual(["failed", "replay", true]);
  });

  test("004 UF-8 | a typed shop reference is sent encoded in the path", async () => {
    const { user, t } = await renderSignedIn("en");
    const route = "POST /demo/payments/a%20b%2Fc";
    server.on({ [route]: json(400, { error: "invalid_input" }) });
    await user.type(screen.getByLabelText(t.shopRef), "a b/c");
    await user.click(screen.getByRole("button", { name: t.apply }));
    await expectFeedback(t.errors.invalid_input!);
    expect(server.calls(route)[0]?.body).toEqual({ status: "confirmed", delivery: "immediate" });
  });

  const ERRORS: [number, string][] = [
    [400, "invalid_input"], [401, "unauthorized"], [404, "not_found"], [409, "invalid_transition"], [503, "storage_unavailable"],
  ];

  test.each(LANGS.flatMap((lang) => ERRORS.map(([status, code]) => [lang, status, code] as const)))(
    "004 UF-8 | an error reply is shown translated (%s, %i %s)", async (lang, status, code) => {
      const { user, t } = await renderSignedIn(lang);
      const route = "POST /demo/payments/" + PENDING_REF;
      server.on({ [route]: json(status, { error: code }) });
      await user.click(screen.getByRole("button", { name: PENDING_REF }));
      const reads = server.calls("GET /demo/payments").length;
      await user.click(screen.getByRole("button", { name: t.apply }));
      await expectFeedback(t.errors[code]!);
      // A rejected decision does not read the records again.
      expect(server.calls("GET /demo/payments")).toHaveLength(reads);
    });

  test.each(LANGS)("004 UF-8 | an unknown error code falls back to the raw code (%s)", async (lang) => {
    const { user, t } = await renderSignedIn(lang);
    const route = "POST /demo/payments/" + PENDING_REF;
    server.on({ [route]: json(400, { error: "invalid_delivery" }) });
    await user.click(screen.getByRole("button", { name: PENDING_REF }));
    await user.click(screen.getByRole("button", { name: t.apply }));
    await expectFeedback("invalid_delivery");
  });

  test("004 UF-8 003 FR-2 | feedback is reworded when the language changes", async () => {
    const { user } = await renderSignedIn("ru");
    const route = "POST /demo/payments/" + PENDING_REF;
    server.on({ [route]: json(404, { error: "not_found" }) });
    await user.click(screen.getByRole("button", { name: PENDING_REF }));
    await user.click(screen.getByRole("button", { name: MESSAGES.ru.apply }));
    await expectFeedback(MESSAGES.ru.errors.not_found!);
    const sent = server.requests.length;

    await user.click(screen.getByRole("button", { name: "EN" }));
    await expectFeedback(MESSAGES.en.errors.not_found!);
    expect(screen.getByRole("heading", { name: MESSAGES.en.heading })).toBeTruthy();
    // The form keeps its input and the switch sends nothing.
    expect((screen.getByLabelText(MESSAGES.en.shopRef) as HTMLInputElement).value).toBe(PENDING_REF);
    expect(server.requests).toHaveLength(sent);
  });
});
