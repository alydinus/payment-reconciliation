import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { AccountView } from "./AccountView";
import { send, type Account, type Reply, type Request, type RunList } from "./api";
import { Feedback } from "./components";
import { usd } from "./format";
import { RunsView } from "./RunsView";
import { Storefront } from "./Storefront";

const ROLE_KEY = "shop-role";

export function App() {
  const [role, setRole] = useState(() => sessionStorage.getItem(ROLE_KEY));
  const [account, setAccount] = useState<Account>();
  const [history, setHistory] = useState<RunList>();
  const [loginFeedback, setLoginFeedback] = useState("");
  const [refreshFeedback, setRefreshFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  // Replies arrive after awaits, so they are checked against the identity at that moment.
  const currentRole = useRef(role);
  const latestAccount = useRef<Account>(undefined);
  const refreshVersion = useRef(0);
  const username = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // Catalog filters are browser-only; signing out clears them for the next person.
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);

  const showRole = useCallback((next: string | null) => {
    currentRole.current = next;
    latestAccount.current = undefined;
    // Replies still on their way belong to the previous identity.
    refreshVersion.current++;
    if (next) sessionStorage.setItem(ROLE_KEY, next);
    else sessionStorage.removeItem(ROLE_KEY);
    setRole(next);
    setAccount(undefined);
    setHistory(undefined);
    setRefreshFeedback("");
    if (!next) {
      setQuery("");
      setCategory(null);
    }
  }, []);

  const request: Request = useCallback(async <T,>(path: string, body?: object, key?: string): Promise<Reply<T>> => {
    const expected = path.startsWith("/api/") ? currentRole.current : null;
    const reply = await send<T>(path, expected, body, key);
    const changed = reply.status === 401 || reply.status === 403 ||
      (path === "/api/account" && reply.ok && (reply.data as Partial<Account>).username !== expected);
    if (expected && expected === currentRole.current && changed) {
      showRole(null);
      setLoginFeedback("Your session changed. Sign in to continue.");
    }
    return reply;
  }, [showRole]);

  const refresh = useCallback(async () => {
    const user = currentRole.current;
    if (!user) return;
    const version = ++refreshVersion.current;
    try {
      const reply = await request<Account & RunList>(user === "admin" ? "/api/reconciliations" : "/api/account");
      if (version !== refreshVersion.current) return;
      if (!reply.ok) throw new Error("Refresh failed");
      if (user === "admin") setHistory(reply.data as RunList);
      else {
        latestAccount.current = reply.data as Account;
        setAccount(latestAccount.current);
      }
      setRefreshFeedback("");
    } catch {
      if (version === refreshVersion.current) setRefreshFeedback("Could not refresh. Retrying shortly.");
    }
  }, [request]);

  useEffect(() => {
    let timer: number | undefined;
    let stopped = false;
    async function poll() {
      await refresh();
      if (!stopped) timer = window.setTimeout(poll, 1000);
    }
    void poll();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [refresh]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      const reply = await request("/login", values);
      if (!reply.ok) {
        setLoginFeedback("Sign-in failed.");
        return;
      }
      form.reset();
      setLoginFeedback("");
      showRole(String(values.username));
      await refresh();
    } catch {
      setLoginFeedback("Could not sign in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function clearFilters() {
    // The search field takes the focus, since the button that had it is gone.
    flushSync(() => {
      setQuery("");
      setCategory(null);
    });
    search.current?.focus();
  }

  function showResults(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    document.getElementById("catalog")?.scrollIntoView();
  }

  async function signOut() {
    setBusy(true);
    try {
      const reply = await request("/logout", {});
      if (!reply.ok) throw new Error("Sign-out failed");
      // The username field can only take the focus once it is visible again.
      flushSync(() => showRole(null));
      username.current?.focus();
    } catch {
      setRefreshFeedback("Could not sign out. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const admin = role === "admin";
  const shopper = Boolean(role) && !admin;
  const session = (
    <div className="session">
      <span id="identity">{role ? "Signed in as " + role : ""}</span>
      <button id="sign-out" type="button" hidden={!role} disabled={busy} onClick={signOut}>Sign out</button>
    </div>
  );
  const brand = (
    <a className="brand" href="/">
      <BrandMark />
      <span className="brand-name">Northwire</span>
    </a>
  );

  return (
    <>
      {admin ? (
        <header className="site-header site-header-office">
          <div className="header-inner">
            {brand}
            <span className="office-tag">Back office</span>
            {session}
          </div>
        </header>
      ) : (
        <header className="site-header">
          <div className="header-inner">
            {brand}
            <form className="search" role="search" onSubmit={showResults}>
              <label htmlFor="search" className="sr-only">Search products</label>
              <input ref={search} id="search" type="search" value={query} placeholder="Headphones, keyboards, lamps…"
                autoComplete="off" onChange={(event) => setQuery(event.target.value)} />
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
      )}
      <main className={admin ? "office" : "store"}>
        <Feedback id="refresh-feedback">{refreshFeedback}</Feedback>
        {!admin && (
          <Storefront query={query} category={category} onCategory={setCategory}
            onClear={clearFilters} />
        )}
        <section className="signin" hidden={Boolean(role)} aria-labelledby="signin-title">
          <div className="signin-copy">
            <h2 id="signin-title">Your Northwire account</h2>
            <p>Orders and store credit appear here after sign-in.</p>
            <p className="signin-detail">Pay for open orders from your balance and keep every top-up and receipt in one place.</p>
          </div>
          <form id="login" hidden={Boolean(role)} onSubmit={signIn}>
            <label>Username <input ref={username} name="username" autoComplete="username" required /></label>
            <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
            <button disabled={busy}>Sign in</button>
            <Feedback id="login-feedback">{loginFeedback}</Feedback>
          </form>
        </section>
        {/* The key drops one identity's feedback and pending clicks before another one is shown. */}
        <div id="account" hidden={!role || admin}>
          <AccountView key={role} user={role ?? ""} account={account} latest={latestAccount} request={request} refresh={refresh} />
        </div>
        <div id="operator" hidden={!admin}>
          <RunsView key={role} history={history} request={request} refresh={refresh} />
        </div>
      </main>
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
    </>
  );
}

/** Two wires meeting at a node: the store's mark. */
function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="9" />
      <path d="M8 23V9l16 14V9" />
    </svg>
  );
}
