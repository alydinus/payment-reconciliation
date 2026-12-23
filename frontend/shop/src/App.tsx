import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { AccountView } from "./AccountView";
import { send, type Account, type Reply, type Request, type RunList } from "./api";
import { Feedback } from "./components";
import { SignInPanel, SiteFooter, SiteHeader } from "./Layout";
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
  // Catalog filters are browser-only; signing out clears them for the next person.
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  // Replies arrive after awaits, so they are checked against the identity at that moment.
  const currentRole = useRef(role);
  const latestAccount = useRef<Account>(undefined);
  const refreshVersion = useRef(0);
  const username = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);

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

  return (
    <>
      <SiteHeader role={role} busy={busy} onSignOut={signOut} account={account}
        query={query} onQuery={setQuery} onSearch={showResults} searchRef={search} />
      <main className={admin ? "office" : "store"}>
        <Feedback id="refresh-feedback">{refreshFeedback}</Feedback>
        {!admin && (
          <Storefront query={query} category={category} onCategory={setCategory}
            onClear={clearFilters} />
        )}
        <SignInPanel hidden={Boolean(role)} busy={busy} feedback={loginFeedback} onSubmit={signIn} usernameRef={username} />
        {/* The key drops one identity's feedback and pending clicks before another one is shown. */}
        <div id="account" hidden={!role || admin}>
          <AccountView key={role} user={role ?? ""} account={account} latest={latestAccount} request={request} refresh={refresh} />
        </div>
        <div id="operator" hidden={!admin}>
          <RunsView key={role} history={history} request={request} refresh={refresh} />
        </div>
      </main>
      <SiteFooter admin={admin} />
    </>
  );
}
