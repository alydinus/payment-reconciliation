import type { FormEvent, RefObject } from "react";
import type { Account } from "./api";
import { Feedback } from "./components";
import { usd } from "./format";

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
  return (
    <div className="session">
      <span id="identity">{role ? "Signed in as " + role : ""}</span>
      <button id="sign-out" type="button" hidden={!role} disabled={busy} onClick={onSignOut}>Sign out</button>
    </div>
  );
}

interface HeaderProps extends SessionProps {
  account?: Account;
  query: string;
  onQuery: (query: string) => void;
  onSearch: (event: FormEvent<HTMLFormElement>) => void;
  searchRef: RefObject<HTMLInputElement | null>;
}

/** The storefront header for visitors and shoppers, or the back-office bar for admin. */
export function SiteHeader({ role, busy, onSignOut, account, query, onQuery, onSearch, searchRef }: HeaderProps) {
  const session = <Session role={role} busy={busy} onSignOut={onSignOut} />;
  if (role === "admin") {
    return (
      <header className="site-header site-header-office">
        <div className="header-inner">
          <Brand />
          <span className="office-tag">Back office</span>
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
          <label htmlFor="search" className="sr-only">Search products</label>
          <input ref={searchRef} id="search" type="search" value={query} placeholder="Headphones, keyboards, lamps…"
            autoComplete="off" onChange={(event) => onQuery(event.target.value)} />
        </form>
        <div className="header-end">
          {shopper && account && (
            <p id="wallet-chip" className="wallet-chip">
              <span className="wallet-chip-label">Store credit</span>{" "}
              <span className="wallet-chip-amount">{usd(account.balanceCents)}</span>
            </p>
          )}
          {shopper && <a className="header-link" href="#account">Your orders</a>}
          {session}
        </div>
      </div>
    </header>
  );
}

interface SignInProps {
  hidden: boolean;
  busy: boolean;
  feedback: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  usernameRef: RefObject<HTMLInputElement | null>;
}

export function SignInPanel({ hidden, busy, feedback, onSubmit, usernameRef }: SignInProps) {
  return (
    <section className="signin" hidden={hidden} aria-labelledby="signin-title">
      <div className="signin-copy">
        <h2 id="signin-title" className="section-title">Your Northwire account</h2>
        <p>Orders and store credit appear here after sign-in.</p>
        <p className="signin-detail">Pay for open orders from your balance and keep every top-up and receipt in one place.</p>
      </div>
      <form id="login" hidden={hidden} onSubmit={onSubmit}>
        <label>Username <input ref={usernameRef} name="username" autoComplete="username" required /></label>
        <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
        <button disabled={busy}>Sign in</button>
        <Feedback id="login-feedback">{feedback}</Feedback>
      </form>
    </section>
  );
}

export function SiteFooter({ admin }: { admin: boolean }) {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        {!admin && (
          <ul className="footer-links">
            <li>Free delivery over $50</li>
            <li>30-day returns</li>
            <li>Two-year warranty</li>
            <li>Help centre</li>
          </ul>
        )}
        <p>{admin
          ? "Northwire is a demo store. Payments run against a mock operator."
          : "Northwire is a demo store. Catalog items are for display only, and payments run against a mock operator."}</p>
      </div>
    </footer>
  );
}
