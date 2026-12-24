// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { useFakeServer } from "../../test/fakeServer";
import { App } from "./App";
import { categoryName, featuredProduct, PRODUCTS, productById, productName } from "./catalog";
import { usd } from "./format";
import { LangProvider } from "./lang";
import { en, ru } from "./messages";

const server = useFakeServer();

afterEach(() => {
  vi.restoreAllMocks();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

/** A visitor: nobody is signed in, so the page polls nothing. */
function renderVisitor() {
  const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
  render(<StrictMode><LangProvider><App /></LangProvider></StrictMode>);
  return user;
}

const count = () => document.querySelector(".catalog-count")?.textContent ?? "";
const cards = () => [...document.querySelectorAll("#catalog .product h3")].map((name) => name.textContent);
const search = () => screen.getByRole("searchbox", { name: ru.header.searchLabel }) as HTMLInputElement;
const pill = (name: string) => within(screen.getByRole("navigation", { name: ru.store.categories })).getByRole("button", { name });

describe("visitor catalog (002 AC-2, AC-3)", () => {
  test("002 AC-2 | a visitor sees the whole catalog with prices, the featured product and a sign-in link", () => {
    renderVisitor();
    expect(count()).toBe(ru.store.count(PRODUCTS.length, null));
    expect(cards()).toEqual(PRODUCTS.map((product) => productName(product, "ru")));
    expect(screen.getByRole("heading", { level: 1, name: productName(featuredProduct(), "ru") })).toBeTruthy();
    expect(document.querySelector("#catalog .price-tag")?.textContent).toBe(usd(PRODUCTS[0]!.priceCents, "ru"));
    expect(pill(ru.store.all).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: ru.signIn.submit }).getAttribute("href")).toBe("/sign-in");
    expect(screen.queryByRole("heading", { name: ru.signIn.title })).toBeNull();
    expect(server.requests).toEqual([]);
  });

  test("002 AC-3 | typing in the search filters the catalog by product name", async () => {
    const user = renderVisitor();
    await user.type(search(), "  клавиатура ");
    expect(cards()).toEqual([productName(productById("keyline-75")!, "ru")]);
    expect(count()).toBe(ru.store.count(1, null));
    expect(server.requests).toEqual([]);
  });

  test("002 AC-3 | a category pill filters the catalog and shows as pressed", async () => {
    const user = renderVisitor();
    const audio = categoryName("Audio", "ru");
    await user.click(pill(audio));
    const inAudio = PRODUCTS.filter((product) => product.category === "Audio").map((product) => productName(product, "ru"));
    expect(cards()).toEqual(inAudio);
    expect(count()).toBe(ru.store.count(inAudio.length, audio));
    expect(pill(audio).getAttribute("aria-pressed")).toBe("true");
    expect(pill(ru.store.all).getAttribute("aria-pressed")).toBe("false");
    // Text and category combine.
    await user.type(search(), "drift");
    expect(cards()).toEqual([productName(productById("drift-buds")!, "ru")]);
    await user.click(pill(ru.store.all));
    expect(cards()).toEqual([productName(productById("drift-buds")!, "ru")]);
  });

  test("002 AC-3 | nothing matching shows the empty state, and clearing it restores the catalog and focuses search", async () => {
    const user = renderVisitor();
    const wearables = categoryName("Wearables", "ru");
    await user.click(pill(wearables));
    await user.type(search(), "лампа");
    expect(cards()).toEqual([]);
    expect(screen.getByText(ru.store.nothingMatches("лампа", wearables))).toBeTruthy();
    expect(screen.getByText(ru.store.emptyHint)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: ru.store.clearFilters }));
    expect(cards()).toHaveLength(PRODUCTS.length);
    expect(search().value).toBe("");
    expect(pill(ru.store.all).getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(search());
  });

  test("002 AC-3 | submitting the search scrolls to the results without a request", async () => {
    const scrolled = vi.fn();
    // jsdom does not lay out pages, so it has no scrollIntoView of its own.
    Element.prototype.scrollIntoView = scrolled;
    const user = renderVisitor();
    await user.type(search(), "mouse{Enter}");
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled.mock.contexts[0]).toBe(document.getElementById("catalog"));
    expect(server.requests).toEqual([]);
  });

  test("002 AC-3 | the wishlist toggle flips its pressed state, stays in the tab and sends no request", async () => {
    const user = renderVisitor();
    const name = productName(productById("glide-pro")!, "ru");
    const heart = screen.getByRole("button", { name: ru.store.saveToWishlist(name) });
    expect(heart.getAttribute("aria-pressed")).toBe("false");
    await user.click(heart);
    expect(heart.getAttribute("aria-pressed")).toBe("true");
    expect(JSON.parse(sessionStorage.getItem("shop-wishlist") ?? "null")).toEqual(["glide-pro"]);
    await user.click(heart);
    expect(heart.getAttribute("aria-pressed")).toBe("false");
    expect(JSON.parse(sessionStorage.getItem("shop-wishlist") ?? "null")).toEqual([]);
    expect(server.requests).toEqual([]);
  });

  test("002 AC-3 | a saved wishlist is read back, and a broken one is ignored", () => {
    sessionStorage.setItem("shop-wishlist", JSON.stringify(["volt-65", 7]));
    const { unmount } = render(<LangProvider><App /></LangProvider>);
    const saved = screen.getByRole("button", { name: ru.store.saveToWishlist(productName(productById("volt-65")!, "ru")) });
    expect(saved.getAttribute("aria-pressed")).toBe("true");
    unmount();
    for (const broken of ["{not json", "{\"a\":1}"]) {
      sessionStorage.setItem("shop-wishlist", broken);
      const page = render(<LangProvider><App /></LangProvider>);
      expect(document.querySelectorAll(".wish[aria-pressed=true]")).toHaveLength(0);
      page.unmount();
    }
  });

  test("002 AC-3 | the toggle still works when storage refuses the write", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const user = renderVisitor();
    const heart = screen.getByRole("button", { name: ru.store.saveToWishlist(productName(productById("nova-pad")!, "ru")) });
    await user.click(heart);
    expect(heart.getAttribute("aria-pressed")).toBe("true");
  });

  test("004 UF-9 | the catalog switches to English and filters by English names", async () => {
    const user = renderVisitor();
    await user.click(screen.getByRole("button", { name: "EN" }));
    expect(count()).toBe(en.store.count(PRODUCTS.length, null));
    await user.type(screen.getByRole("searchbox", { name: en.header.searchLabel }), "keyboard");
    expect(cards()).toEqual(["Keyline 75 keyboard"]);
    expect(screen.getByText(en.footer.storeNote)).toBeTruthy();
  });
});
