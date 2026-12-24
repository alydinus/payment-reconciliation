import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { AccountView } from "./AccountView";
import { send, type Account, type Reply, type Request, type RunList } from "./api";
import { Feedback, useSay } from "./components";
import { SignInNote, SignInPanel, SiteFooter, SiteHeader } from "./Layout";
import { go, usePath } from "./route";
import { RunsView } from "./RunsView";
import { Storefront } from "./Storefront";

const ROLE_KEY = "shop-role";

export function App() {
  const [role, setRole] = useState(() => sessionStorage.getItem(ROLE_KEY));
  const [account, setAccount] = useState<Account>();
  const [entries, setEntries] = useState<RunList>();
  const path = usePath();
  const [loginFeedback, setLoginFeedback] = useSay();
  const [refreshFeedback, setRefreshFeedback] = useSay();
  const [busy, setBusy] = useState(false);
  // Catalog filters are browser-only; signing out clears them for the next person.
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  // Replies arrive after awaits, so they are checked against the identity at that moment.
  const currentRole = useRef(role);
  const latestAccount = useRef<Account>(undefined);
  const refreshVersion = useRef(0);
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
    setEntries(undefined);
    setRefreshFeedback(null);
    if (!next) {
      setQuery("");
      setCategory(null);
      // Signing out and every ended session lead to the sign-in page, which keeps the login feedback.
      go("/sign-in");
    }
  }, [setRefreshFeedback]);

  const request: Request = useCallback(async <T,>(path: string, body?: object, key?: string): Promise<Reply<T>> => {
    const expected = path.startsWith("/api/") ? currentRole.current : null;
    const reply = await send<T>(path, expected, body, key);
    const changed = reply.status === 401 || reply.status === 403 ||
      (path === "/api/account" && reply.ok && (reply.data as Partial<Account>).username !== expected);
    if (expected && expected === currentRole.current && changed) {
      showRole(null);
      setLoginFeedback((t) => t.feedback.sessionChanged);
    }
    return reply;
  }, [showRole, setLoginFeedback]);

  const refresh = useCallback(async () => {
    const user = currentRole.current;
    if (!user) return;
    const version = ++refreshVersion.current;
    try {
      const reply = await request<Account & RunList>(user === "admin" ? "/api/reconciliations" : "/api/account");
      if (version !== refreshVersion.current) return;
      if (!reply.ok) throw new Error("Refresh failed");
      if (user === "admin") setEntries(reply.data as RunList);
      else {
        latestAccount.current = reply.data as Account;
        setAccount(latestAccount.current);
      }
      setRefreshFeedback(null);
    } catch {
      if (version === refreshVersion.current) setRefreshFeedback((t) => t.feedback.refreshError);
    }
  }, [request, setRefreshFeedback]);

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
        // A visitor who already left the sign-in page gets no message to find on a later visit (AC-14).
        if (window.location.pathname === "/sign-in") setLoginFeedback((t) => t.feedback.signInFailed);
        return;
      }
      form.reset();
      setLoginFeedback(null);
      showRole(String(values.username));
      // Replaced, so Back from the storefront does not return to the form.
      go("/", { replace: true });
      await refresh();
    } catch {
      if (window.location.pathname === "/sign-in") setLoginFeedback((t) => t.feedback.signInError);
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
      // The sign-in page focuses Username when it appears.
      showRole(null);
    } catch {
      setRefreshFeedback((t) => t.feedback.signOutError);
    } finally {
      setBusy(false);
    }
  }

  // Signed in, the sign-in page is not shown: the address is replaced by "/" below.
  const signInPage = !role && path === "/sign-in";
  useEffect(() => {
    // currentRole is updated before showRole(null) navigates, so a render that already has the new
    // path but still the old role cannot send an ended session back to the storefront.
    if (role && currentRole.current && path === "/sign-in") go("/", { replace: true });
  }, [role, path]);
  // A message on the sign-in page lasts until the visitor leaves for the storefront (AC-14).
  useEffect(() => {
    if (!role && path === "/") setLoginFeedback(null);
  }, [role, path, setLoginFeedback]);

  const admin = role === "admin";

  return (
    <>
      <SiteHeader variant={signInPage ? "sign-in" : "store"} role={role} busy={busy} onSignOut={signOut} account={account}
        query={query} onQuery={setQuery} onSearch={showResults} searchRef={search} />
      <main className={signInPage ? "signin-page" : admin ? "office" : "store"}>
        <Feedback id="refresh-feedback" say={refreshFeedback} />
        {!admin && !signInPage && (
          <Storefront query={query} category={category} onCategory={setCategory}
            onClear={clearFilters} />
        )}
        {signInPage && <SignInPanel busy={busy} feedback={loginFeedback} onSubmit={signIn} />}
        {!role && !signInPage && <SignInNote />}
        {/* The key drops one identity's feedback and pending clicks before another one is shown. */}
        <div id="account" hidden={!role || admin}>
          <AccountView key={role} user={role ?? ""} account={account} latest={latestAccount} request={request} refresh={refresh} />
        </div>
        <div id="operator" hidden={!admin}>
          <RunsView key={role} history={entries} request={request} refresh={refresh} />
        </div>
      </main>
      <SiteFooter admin={admin} />
    </>
  );
}
