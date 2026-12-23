// @vitest-environment jsdom
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useFakeServer } from "../../test/fakeServer";
import { MESSAGES as OPERATOR } from "../../operator/src/messages";
import { MESSAGES as SHOP } from "../../shop/src/messages";
import { LANG_KEY } from "./i18n";
import { createLang, useSay, type BaseMessages } from "./LangContext";

// Only to unmount and clear both stores after each test. Nothing here may call the network.
const server = useFakeServer();

interface TestMessages extends BaseMessages { greeting: string }

const DICTIONARIES = {
  ru: { title: "Заголовок", langGroup: "Язык", greeting: "Привет" },
  en: { title: "Title", langGroup: "Language", greeting: "Hello" },
} satisfies Record<"ru" | "en", TestMessages>;

const { LangProvider, useLang, LangSwitcher } = createLang<TestMessages>(DICTIONARIES);

function Greeting() {
  const { lang, t } = useLang();
  return <p data-testid="greeting" data-lang={lang}>{t.greeting}</p>;
}

function renderPage() {
  const user = userEvent.setup();
  const view = render(<StrictMode><LangProvider><LangSwitcher /><Greeting /></LangProvider></StrictMode>);
  return { user, ...view };
}

const greeting = () => screen.getByTestId("greeting").textContent;
const ruButton = () => screen.getByRole("button", { name: "RU" });
const enButton = () => screen.getByRole("button", { name: "EN" });

function expectLang(lang: "ru" | "en") {
  const t = DICTIONARIES[lang];
  expect(greeting()).toBe(t.greeting);
  expect(document.documentElement.lang).toBe(lang);
  expect(document.title).toBe(t.title);
  expect(ruButton().getAttribute("aria-pressed")).toBe(String(lang === "ru"));
  expect(enButton().getAttribute("aria-pressed")).toBe(String(lang === "en"));
  expect(screen.getByRole("group", { name: t.langGroup })).toBeTruthy();
}

beforeEach(() => {
  // The document outlives each test, so start every test from a page with no language set.
  document.documentElement.lang = "";
  document.title = "";
});

afterEach(() => {
  vi.restoreAllMocks();
  expect(server.requests).toEqual([]);
});

describe("004 UF-9 | language provider", () => {
  test("004 UF-9 003 AC-1 | with no saved choice the page is in Russian, with the Russian lang and title", () => {
    renderPage();
    expectLang("ru");
    expect(localStorage.getItem(LANG_KEY)).toBeNull();
  });

  test("004 UF-9 003 AC-2 | switching to EN changes the text, lang and title at once and saves the choice", async () => {
    const { user } = renderPage();
    await user.click(enButton());
    expectLang("en");
    expect(localStorage.getItem(LANG_KEY)).toBe("en");

    await user.click(ruButton());
    expectLang("ru");
    expect(localStorage.getItem(LANG_KEY)).toBe("ru");
  });

  test("004 UF-9 003 AC-2 | the saved choice survives a remount", async () => {
    const { user, unmount } = renderPage();
    await user.click(enButton());
    unmount();
    document.documentElement.lang = "";
    document.title = "";

    renderPage();
    expectLang("en");
  });

  test.each(["de", "EN", "", "constructor"])("004 UF-9 003 AC-3 | an unknown saved value %j means Russian", (saved) => {
    localStorage.setItem(LANG_KEY, saved);
    renderPage();
    expectLang("ru");
  });

  test("004 UF-9 003 AC-3 | a throwing localStorage still renders Russian and switches in memory", async () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const { user } = renderPage();
    expectLang("ru");
    expect(getItem).toHaveBeenCalledWith(LANG_KEY);

    await user.click(enButton());
    expectLang("en");
    expect(setItem).toHaveBeenCalledWith(LANG_KEY, "en");
  });

  test("004 UF-9 003 AC-3 | a localStorage that cannot even be read still renders Russian and switches", async () => {
    const real = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    try {
      const { user } = renderPage();
      expectLang("ru");
      await user.click(enButton());
      expectLang("en");
    } finally {
      Object.defineProperty(window, "localStorage", real);
    }
  });

  test("004 UF-9 003 AC-11 | the switcher works from the keyboard with Enter and Space and shows the pressed state", async () => {
    const { user } = renderPage();
    await user.tab();
    expect(document.activeElement).toBe(ruButton());
    await user.tab();
    expect(document.activeElement).toBe(enButton());
    await user.keyboard("{Enter}");
    expectLang("en");

    await user.tab({ shift: true });
    expect(document.activeElement).toBe(ruButton());
    await user.keyboard(" ");
    expectLang("ru");
    expect(localStorage.getItem(LANG_KEY)).toBe("ru");
  });

  test("004 UF-9 003 FR-2 | the switcher buttons are plain buttons named RU and EN, each in its own language", () => {
    renderPage();
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((button) => [button.textContent, button.getAttribute("lang"), button.getAttribute("type")]))
      .toEqual([["RU", "ru", "button"], ["EN", "en", "button"]]);
  });

  test("004 UF-9 | useLang outside its provider fails loudly", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderHook(() => useLang())).toThrow("useLang is used outside LangProvider");
  });

  test.each([["shop", SHOP], ["operator", OPERATOR]] as const)(
    "004 UF-9 003 AC-1 | the %s page's provider starts in Russian with its Russian title", async (_page, messages) => {
      const page = createLang<BaseMessages>(messages);
      const user = userEvent.setup();
      render(<page.LangProvider><page.LangSwitcher /></page.LangProvider>);
      expect(document.documentElement.lang).toBe("ru");
      expect(document.title).toBe(messages.ru.title);
      expect(screen.getByRole("group", { name: messages.ru.langGroup })).toBeTruthy();
      await user.click(enButton());
      expect(document.documentElement.lang).toBe("en");
      expect(document.title).toBe(messages.en.title);
      expect(screen.getByRole("group", { name: messages.en.langGroup })).toBeTruthy();
    });
});

describe("004 UF-9 | feedback state", () => {
  test("004 UF-9 003 FR-2 | useSay stores a message function, not its result, so it can be reworded", () => {
    const { result } = renderHook(() => useSay<TestMessages>());
    expect(result.current[0]).toBeNull();
    const say = (t: TestMessages) => t.greeting + "!";
    act(() => result.current[1](say));
    expect(result.current[0]).toBe(say);
    expect(result.current[0]?.(DICTIONARIES.en)).toBe("Hello!");
    const setter = result.current[1];
    act(() => result.current[1](null));
    expect(result.current[0]).toBeNull();
    // The setter is stable, so effects that depend on it do not rerun.
    expect(result.current[1]).toBe(setter);
  });
});
