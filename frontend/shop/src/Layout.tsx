import type { FormEvent, MouseEvent, RefObject } from "react";
import type { Account } from "./api";
import { Feedback, type Say } from "./components";
import { usd } from "./format";
import { LangSwitcher, useLang } from "./lang";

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
    <a className="brand" href="/">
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
  usernameRef: RefObject<HTMLInputElement | null>;
}

/** The storefront header for visitors and shoppers, or the back-office bar for admin. */
export function SiteHeader({ role, busy, onSignOut, account, query, onQuery, onSearch, searchRef, usernameRef }: HeaderProps) {
  const { lang, t } = useLang();
  const session = <Session role={role} busy={busy} onSignOut={onSignOut} />;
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
  // Focusing the field and then letting the browser jump to #sign-in left it unfocused in Chromium,
  // so the link scrolls and focuses itself.
  function goToSignIn(event: MouseEvent<HTMLAnchorElement>) {
    // Ctrl, Cmd, Shift or Alt still opens /#sign-in the browser's way, such as in a new tab.
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    document.getElementById("sign-in")?.scrollIntoView({ block: "start" });
    usernameRef.current?.focus({ preventScroll: true });
  }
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
          {/* A link, not a button: the panel's submit stays the only "Sign in" button. */}
          {!shopper && <a id="header-sign-in" className="header-link" href="#sign-in" onClick={goToSignIn}>{t.signIn.submit}</a>}
          <LangSwitcher />
          {session}
        </div>
      </div>
    </header>
  );
}

interface SignInProps {
  hidden: boolean;
  busy: boolean;
  feedback: Say | null;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  usernameRef: RefObject<HTMLInputElement | null>;
}

export function SignInPanel({ hidden, busy, feedback, onSubmit, usernameRef }: SignInProps) {
  const { t } = useLang();
  return (
    <section id="sign-in" className="signin" hidden={hidden} aria-labelledby="signin-title">
      <div className="signin-copy">
        <h2 id="signin-title" className="section-title">{t.signIn.title}</h2>
        <p>{t.signIn.intro}</p>
        <p className="signin-detail">{t.signIn.detail}</p>
      </div>
      <form id="login" hidden={hidden} onSubmit={onSubmit}>
        <label>{t.signIn.username} <input ref={usernameRef} name="username" autoComplete="username" required /></label>
        <label>{t.signIn.password} <input name="password" type="password" autoComplete="current-password" required /></label>
        <button disabled={busy}>{t.signIn.submit}</button>
        <Feedback id="login-feedback" say={feedback} />
      </form>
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
