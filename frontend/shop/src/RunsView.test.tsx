// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { describe, expect, test } from "vitest";
import { json, lost, pending, useFakeServer } from "../../test/fakeServer";
import type { Run, RunList } from "./api";
import { App } from "./App";
import { codeLabel, signed } from "./format";
import { LangProvider } from "./lang";
import { en, ru } from "./messages";

const server = useFakeServer();

const RUN_1 = "50000000-0000-4000-8000-000000000001";
const RUN_2 = "50000000-0000-4000-8000-000000000002";
const TOP_UP = "70000000-0000-4000-8000-000000000001";
const PAYMENT = "pay_0123456789abcdef";
const ENTRY = "e0000000-0000-4000-8000-000000000001";

function run(id: string, changes: Partial<Run> = {}): Run {
  return {
    id, status: "completed", startedAt: "2026-12-20T10:00:00Z", finishedAt: "2026-12-20T10:00:02Z",
    scanned: 0, duplicates: 0, recovered: [], discrepancies: [], ...changes,
  };
}

function list(runs: Run[], changes: Partial<RunList> = {}): RunList {
  return { runs, totalRuns: runs.length, notificationIssues: [], ...changes };
}

/** The history the admin's polls read; the test changes it in place. */
function serveHistory(history: RunList) {
  server.on({ "GET /api/reconciliations": () => json(200, history) });
  return history;
}

function renderAdmin() {
  sessionStorage.setItem("shop-role", "admin");
  const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
  render(<StrictMode><LangProvider><App /></LangProvider></StrictMode>);
  return user;
}

const byId = (id: string) => {
  const element = document.getElementById(id);
  if (!element) throw new Error("no element #" + id);
  return element;
};
const text = (id: string) => byId(id).textContent ?? "";
const startButton = () => screen.getByRole("button", { name: ru.runs.start });

describe("admin reconciliation view (UF-3, UF-4, 001 FR-4)", () => {
  test("004 UF-3 | a run lists the recovered credit with its reference, amount, time and operator payment", async () => {
    serveHistory(list([run(RUN_1, {
      scanned: 3, recovered: [{
        id: ENTRY, deltaCents: 2500, source: "reconciliation", topUpId: TOP_UP, runId: RUN_1,
        createdAt: "2026-12-20T10:00:01Z", paymentId: PAYMENT,
      }],
    })]));
    renderAdmin();
    await waitFor(() => expect(text("runs")).toContain(RUN_1));
    const article = byId("runs").querySelector("article")!;
    expect(within(article).getByRole("heading", { level: 3 }).textContent).toBe(codeLabel(ru, "completed") + " · " + RUN_1);
    expect(article.textContent).toContain(ru.runs.counts(3, 1, 0));
    const [row] = within(article).getAllByRole("row").slice(1);
    const cells = within(row!).getAllByRole("cell").map((cell) => cell.textContent);
    expect(cells).toEqual([
      ENTRY, signed(2500, "ru"), codeLabel(ru, "reconciliation"), TOP_UP, RUN_1, "2026-12-20 10:00:01 UTC", PAYMENT,
    ]);
    // References keep the whole ID for copying even though the middle is styled away.
    expect(within(row!).getByTitle(TOP_UP)).toBeTruthy();
    expect(article.textContent).toContain("2026-12-20 10:00:00 UTC");
  });

  test("004 UF-4 | a late webhook after recovery is counted as already processed, with nothing recovered", async () => {
    serveHistory(list([run(RUN_2, { scanned: 1, duplicates: 1 })]));
    renderAdmin();
    await waitFor(() => expect(text("runs")).toContain(ru.runs.counts(1, 0, 1)));
    expect(within(byId("runs")).queryByRole("table")).toBeNull();
  });

  test("001 FR-4 | discrepancies and rejected notifications are shown with their reasons", async () => {
    serveHistory(list([run(RUN_1, {
      status: "completed_with_issues", scanned: 2,
      discrepancies: [
        { id: "d1", shopRef: TOP_UP, paymentId: PAYMENT, reason: "amount_mismatch", createdAt: "2026-12-20T10:00:01Z" },
        { id: "d2", shopRef: "", paymentId: PAYMENT, reason: "something_new", createdAt: "" },
      ],
    })], {
      notificationIssues: [
        { id: "n1", shopRef: TOP_UP, paymentId: PAYMENT, reason: "currency_mismatch", createdAt: "2026-12-20T09:00:00Z" },
      ],
    }));
    renderAdmin();
    await waitFor(() => expect(text("runs")).toContain(RUN_1));
    const issues = [...byId("runs").querySelectorAll(".run-issue")].map((issue) => issue.textContent);
    expect(issues).toEqual([
      codeLabel(ru, "amount_mismatch") + " · " + TOP_UP + " · 2026-12-20T10:00:01Z",
      // An untranslated reason is shown raw; without a shop reference the payment is named.
      "something_new · " + PAYMENT,
    ]);
    expect(text("runs")).toContain(codeLabel(ru, "completed_with_issues"));
    const [rejected] = within(byId("notification-issues")).getAllByRole("row").slice(1);
    expect(within(rejected!).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
      codeLabel(ru, "currency_mismatch"), TOP_UP, PAYMENT, "2026-12-20 09:00:00 UTC",
    ]);
  });

  test("001 FR-4 | a failed run shows its error, and older runs are summarised in a note", async () => {
    serveHistory(list([run(RUN_1, { status: "failed", error: "scan_timeout", finishedAt: undefined })], { totalRuns: 7 }));
    renderAdmin();
    await waitFor(() => expect(text("runs")).toContain(codeLabel(ru, "scan_timeout")));
    expect(text("runs-note")).toBe(ru.runs.note(1, 7));
    expect(text("runs")).not.toContain(ru.runs.finishedAt);
  });

  test("004 UF-3 | starting a run on demand shows its ID and the new run after the refresh", async () => {
    const history = serveHistory(list([]));
    server.on({
      "POST /api/reconciliations": () => {
        history.runs = [run(RUN_2, { status: "running", finishedAt: undefined })];
        history.totalRuns = 1;
        return json(202, { id: RUN_2, status: "running" });
      },
    });
    const user = renderAdmin();
    await waitFor(() => expect(text("runs")).toBe(ru.runs.none));
    expect(text("notification-issues")).toBe(ru.noRecords);
    await user.click(startButton());
    await waitFor(() => expect(text("run-feedback")).toBe(ru.runs.started(RUN_2)));
    await waitFor(() => expect(text("runs")).toContain(codeLabel(ru, "running") + " · " + RUN_2));
    const [start] = server.calls("POST /api/reconciliations");
    expect(start?.headers["x-shop-user"]).toBe("admin");
    expect(start?.body).toEqual({});
  });

  test("004 UF-3 | a run already in progress is reported as run_busy with its ID", async () => {
    serveHistory(list([]));
    server.on({ "POST /api/reconciliations": json(409, { error: "run_busy", id: RUN_1 }) });
    const user = renderAdmin();
    await waitFor(() => expect(text("runs")).toBe(ru.runs.none));
    await user.click(startButton());
    await waitFor(() => expect(text("run-feedback")).toBe(codeLabel(ru, "run_busy") + " · " + RUN_1));
  });

  test("004 UF-3 | run_busy without an ID, a lost reply, and a start in progress", async () => {
    serveHistory(list([]));
    server.on({ "POST /api/reconciliations": json(409, { error: "run_busy" }) });
    const user = renderAdmin();
    await waitFor(() => expect(text("runs")).toBe(ru.runs.none));
    await user.click(startButton());
    await waitFor(() => expect(text("run-feedback")).toBe(codeLabel(ru, "run_busy")));

    server.on({ "POST /api/reconciliations": lost });
    await user.click(startButton());
    await waitFor(() => expect(text("run-feedback")).toBe(ru.runs.startUnconfirmed));

    server.on({ "POST /api/reconciliations": () => pending() });
    await user.click(startButton());
    await waitFor(() => expect(startButton()).toHaveProperty("disabled", true));
  });

  test("002 AC-10 | the admin view is a back office with no catalog, search or wallet", async () => {
    serveHistory(list([]));
    const user = renderAdmin();
    await waitFor(() => expect(text("runs")).toBe(ru.runs.none));
    expect(screen.getByText(ru.header.backOffice)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: ru.runs.title })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: ru.store.catalogTitle })).toBeNull();
    expect(screen.queryByRole("search")).toBeNull();
    expect(document.getElementById("wallet-chip")).toBeNull();
    expect(byId("account").hidden).toBe(true);
    expect(screen.getByText(ru.footer.officeNote)).toBeTruthy();
    expect(server.calls("GET /api/account")).toEqual([]);
    // The language switch works here too.
    await user.click(screen.getByRole("button", { name: "EN" }));
    expect(screen.getByRole("button", { name: en.runs.start })).toBeTruthy();
    expect(text("runs")).toBe(en.runs.none);
  });
});
