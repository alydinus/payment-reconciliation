import { useEffect, useRef, type FormEvent, type RefObject } from "react";
import type { Account } from "./api";
import { Feedback, type Say } from "./components";
import { usd } from "./format";
import { LangSwitcher, useLang } from "./lang";
import { followLink } from "./route";

/** Two wires meeting at a node: the store's mark. */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" />
      <path d="M8 23V9l16 14V9" />
    </svg>
  );
}

function Brand() {
  return (
    <a className="brand" href="/" onClick={followLink("/")}>
      <BrandMark />
      <span className="brand-name">Northwire</span>
    </a>
  );
}

interface SessionProps {
  role: string | null;
  busy: boolean;
  onSignOut: () => void;
}

function Session({ role, busy, onSignOut }: SessionProps) {
  const { t } = useLang();
  return (
    <div className="session">
      <span id="identity">{role ? t.header.signedInAs(role) : ""}</span>
      <button id="sign-out" type="button" hidden={!role} disabled={busy} onClick={onSignOut}>{t.header.signOut}</button>
    </div>
  );
}

interface HeaderProps extends SessionProps {
  account?: Account;
  query: string;
  onQuery: (query: string) => void;
  onSearch: (event: FormEvent<HTMLFormElement>) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  /** The sign-in page shows only the brand and the language switcher. */
  variant: "store" | "sign-in";
}

/** The storefront header for visitors and shoppers, the back-office bar for admin, or the sign-in page's bar. */
export function SiteHeader({ role, busy, onSignOut, account, query, onQuery, onSearch, searchRef, variant }: HeaderProps) {
  const { lang, t } = useLang();
  const session = <Session role={role} busy={busy} onSignOut={onSignOut} />;
  if (variant === "sign-in") {
    return (
      <header className="site-header site-header-signin">
        <div className="header-inner">
          <Brand />
          <LangSwitcher />
          {/* Empty and hidden while signed out, but kept so #identity and #sign-out exist on every page. */}
          {session}
        </div>
      </header>
    );
  }
  if (role === "admin") {
    return (
      <header className="site-header site-header-office">
        <div className="header-inner">
          <Brand />
          <span className="office-tag">{t.header.backOffice}</span>
          <LangSwitcher />
          {session}
        </div>
      </header>
    );
  }
  const shopper = Boolean(role);
  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <form className="search" role="search" onSubmit={onSearch}>
          <label htmlFor="search" className="sr-only">{t.header.searchLabel}</label>
          <input ref={searchRef} id="search" type="search" value={query} placeholder={t.header.searchPlaceholder}
            autoComplete="off" onChange={(event) => onQuery(event.target.value)} />
        </form>
        <div className="header-end">
          {shopper && account && (
            <p id="wallet-chip" className="wallet-chip">
              <span className="wallet-chip-label">{t.header.storeCredit}</span>{" "}
              <span className="wallet-chip-amount">{usd(account.balanceCents, lang)}</span>
            </p>
          )}
          {shopper && <a className="header-link" href="#account">{t.header.yourOrders}</a>}
          {/* A link, not a button: the sign-in page's submit stays the only "Sign in" button. */}
          {!shopper && <a id="header-sign-in" className="header-link" href="/sign-in" onClick={followLink("/sign-in")}>{t.signIn.submit}</a>}
          <LangSwitcher />
          {session}
        </div>
      </div>
    </header>
  );
}

interface SignInProps {
  busy: boolean;
  feedback: Say | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

/** The sign-in page's panel. Username takes the focus whenever the page appears, whatever led there. */
export function SignInPanel({ busy, feedback, onSubmit }: SignInProps) {
  const { t } = useLang();
  const username = useRef<HTMLInputElement>(null);
  useEffect(() => {
    username.current?.focus();
  }, []);
  return (
    <section id="sign-in" className="signin" aria-labelledby="signin-title">
      <div className="signin-copy">
        <h2 id="signin-title" className="section-title">{t.signIn.title}</h2>
        <p>{t.signIn.intro}</p>
        <p className="signin-detail">{t.signIn.detail}</p>
      </div>
      <form id="login" onSubmit={onSubmit}>
        <label>{t.signIn.username} <input ref={username} name="username" autoComplete="username" required /></label>
        <label>{t.signIn.password} <input name="password" type="password" autoComplete="current-password" required /></label>
        <button disabled={busy}>{t.signIn.submit}</button>
        <Feedback id="login-feedback" say={feedback} />
      </form>
    </section>
  );
}

/** The signed-out storefront's pointer to the sign-in page, where the panel used to be. */
export function SignInNote() {
  const { t } = useLang();
  return (
    <section id="sign-in-note" className="signin-note">
      <p>{t.signIn.intro}</p>
      <a href="/sign-in" onClick={followLink("/sign-in")}>{t.signIn.noteLink}</a>
    </section>
  );
}

export function SiteFooter({ admin }: { admin: boolean }) {
  const { t } = useLang();
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        {!admin && (
          <ul className="footer-links">
            {t.footer.links.map((link, index) => <li key={index}>{link}</li>)}
          </ul>
        )}
        <p>{admin ? t.footer.officeNote : t.footer.storeNote}</p>
      </div>
    </footer>
  );
}
