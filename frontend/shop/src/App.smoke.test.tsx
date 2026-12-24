// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import { StrictMode } from "react";
import { describe, expect, test } from "vitest";
import { json, useFakeServer } from "../../test/fakeServer";
import { App } from "./App";
import { LangProvider } from "./lang";
import { ru } from "./messages";

const server = useFakeServer();

/** The tree main.tsx renders. */
function renderPage() {
  return render(<StrictMode><LangProvider><App /></LangProvider></StrictMode>);
}

describe("page test tooling", () => {
  test("004 FR-2 | the shop page renders under jsdom with a fake network", async () => {
    window.history.replaceState(null, "", "/sign-in");
    renderPage();
    const title = await screen.findByRole("heading", { name: ru.signIn.title });
    expect(title.closest("section")?.hidden).toBe(false);
    expect(screen.getByRole("button", { name: ru.signIn.submit })).toBeTruthy();
    // Signed out, the page asks the server for nothing.
    expect(server.requests).toEqual([]);
  });

  test("004 FR-2 | a signed-in tab reads its account through the fake network", async () => {
    sessionStorage.setItem("shop-role", "alice");
    server.on({
      "GET /api/account": json(200, {
        username: "alice", balanceCents: 1250, topUps: [], orders: [], attempts: [], entries: [],
      }),
    });
    renderPage();
    await waitFor(() => expect(server.calls("GET /api/account").length).toBeGreaterThan(0));
    const [first] = server.calls("GET /api/account");
    expect(first?.headers["x-shop-user"]).toBe("alice");
    expect(first?.body).toBeUndefined();
    expect(screen.queryByRole("heading", { name: ru.signIn.title, hidden: true })).toBeNull();
  });

  test("004 FR-2 | the entry module mounts the page into #root", async () => {
    const root = document.createElement("div");
    root.id = "root";
    document.body.append(root);
    window.history.replaceState(null, "", "/sign-in");
    try {
      await import("./main");
      const title = await within(root).findByRole("heading", { name: ru.signIn.title });
      expect(title).toBeTruthy();
      expect(document.documentElement.lang).toBe("ru");
      expect(document.title).toBe(ru.title);
      expect(server.requests).toEqual([]);
    } finally {
      root.remove();
    }
  });
});
