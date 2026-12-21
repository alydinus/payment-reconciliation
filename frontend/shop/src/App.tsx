import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { AccountView } from "./AccountView";
import { send, type Account, type Reply, type Request, type RunList } from "./api";
import { Feedback } from "./components";
import { RunsView } from "./RunsView";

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
      <header>
        <a className="brand" href="/"><span className="brand-mark" aria-hidden="true">W</span> Demo Shop</a>
        <span className="session">
          <span id="identity">{role ? "Signed in as " + role : ""}</span>{" "}
          <button id="sign-out" type="button" hidden={!role} disabled={busy} onClick={signOut}>Sign out</button>
        </span>
      </header>
      <h1>Shop wallet</h1>
      <form id="login" hidden={Boolean(role)} onSubmit={signIn}>
        <label>Username <input ref={username} name="username" autoComplete="username" required /></label>
        <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
        <button disabled={busy}>Sign in</button>
        <Feedback id="login-feedback">{loginFeedback}</Feedback>
      </form>
      <Feedback id="refresh-feedback">{refreshFeedback}</Feedback>
      {/* The key drops one identity's feedback and pending clicks before another one is shown. */}
      <div id="account" hidden={!role || admin}>
        <AccountView key={role} user={role ?? ""} account={account} latest={latestAccount} request={request} refresh={refresh} />
      </div>
      <div id="operator" hidden={!admin}>
        <RunsView key={role} history={history} request={request} refresh={refresh} />
      </div>
    </>
  );
}
