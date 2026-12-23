import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { LANGS, readLang, saveLang, type Lang } from "./i18n";

/** What every page dictionary must provide for the shared parts. */
export interface BaseMessages {
  /** The document title. */
  title: string;
  /** The accessible name of the switcher group. Must not contain a word the tests match. */
  langGroup: string;
}

export interface LangValue<M> {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: M;
}

/** Feedback is kept as a message, not finished text, so a language switch rewords it. */
export type Say<M> = (t: M) => string;

/** Feedback state. The setter is wrapped, because React would call a bare function as an updater. */
export function useSay<M>() {
  const [say, setSayState] = useState<Say<M> | null>(null);
  const setSay = useCallback((next: Say<M> | null) => setSayState(() => next), []);
  return [say, setSay] as const;
}

const storage = () => window.localStorage;

/**
 * Builds the provider, hook and switcher for one page's dictionaries. Each page has its own,
 * so the shop and the operator page never share message types.
 */
export function createLang<M extends BaseMessages>(dictionaries: Readonly<Record<Lang, M>>) {
  const Context = createContext<LangValue<M> | null>(null);

  function LangProvider({ children }: { children: ReactNode }) {
    const [lang, setLangState] = useState(() => readLang(storage));
    const setLang = useCallback((next: Lang) => {
      saveLang(storage, next);
      setLangState(next);
    }, []);
    const t = dictionaries[lang];
    // Before paint, so the first frame never shows one language under the other's lang and title.
    useLayoutEffect(() => {
      document.documentElement.lang = lang;
      document.title = t.title;
    }, [lang, t]);
    const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
    return <Context.Provider value={value}>{children}</Context.Provider>;
  }

  function useLang(): LangValue<M> {
    const value = useContext(Context);
    if (!value) throw new Error("useLang is used outside LangProvider");
    return value;
  }

  /** RU and EN as a pressed-state pair. Visible text only, so the names stay exactly "RU" and "EN". */
  function LangSwitcher() {
    const { lang, setLang, t } = useLang();
    return (
      <div className="lang-switch" role="group" aria-label={t.langGroup}>
        {LANGS.map((item) => (
          <button key={item} type="button" lang={item} aria-pressed={lang === item} onClick={() => setLang(item)}>
            {item.toUpperCase()}
          </button>
        ))}
      </div>
    );
  }

  return { LangProvider, useLang, LangSwitcher };
}
