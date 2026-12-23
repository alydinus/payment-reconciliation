import { useCallback, useEffect, useState, type FormEvent } from "react";

interface Payment {
  shopRef: string; paymentId: string; amountCents: number; status: string; delivery?: string; updatedAt: string;
}

const messages: Record<string, string> = {
  unauthorized: "Sign-in failed or expired. Sign in again.",
  invalid_input: "Check the shop reference and the selected values.",
  invalid_transition: "The payment's current state does not allow this change.",
  not_found: "No payment has this shop reference.",
  storage_unavailable: "The operator is temporarily unavailable. Try again.",
};
const describe = (error: unknown) => {
  const code = error instanceof Error ? error.message : String(error);
  return messages[code] ?? code;
};

async function request<T>(url: string, payload?: object): Promise<T> {
  const response = await fetch(url, payload && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usd = (cents: number) => dollars.format(cents / 100);
// The statuses with their own pill colour and KPI tile, in display order.
const STATUSES = [
  { status: "pending", title: "Pending" },
  { status: "confirmed", title: "Confirmed" },
  { status: "failed", title: "Failed" },
] as const;
const KNOWN = new Set<string>(STATUSES.map(({ status }) => status));
const pillTone = (status: string) => (KNOWN.has(status) ? status : "other");

// Display only: tallies the records already on the page.
const countOf = (payments: Payment[], status: string) => payments.filter((payment) => payment.status === status).length;

export function App() {
  const [signedIn, setSignedIn] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [mode, setMode] = useState("auto");
  const [shopRef, setShopRef] = useState("");
  const [status, setStatus] = useState("confirmed");
  const [delivery, setDelivery] = useState("immediate");
  const [feedback, setFeedback] = useState("");
  // A replay repeats the payment's existing status, so there is nothing to choose.
  const replay = delivery === "replay";

  const refresh = useCallback(async () => {
    const view = await request<{ payments: Payment[]; mode: string }>("/demo/payments");
    setPayments(view.payments);
    setMode(view.mode);
    setSignedIn(true);
  }, []);

  useEffect(() => {
    refresh().catch((error) => {
      if (error.message !== "unauthorized") setFeedback(describe(error));
    });
  }, [refresh]);

  const submit = (action: (form: HTMLFormElement) => Promise<string>) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    setFeedback("");
    try {
      setFeedback(await action(form));
    } catch (error) {
      setFeedback(describe(error));
    }
  };

  const signIn = submit(async (form) => {
    await request("/login", Object.fromEntries(new FormData(form)));
    form.reset();
    await refresh();
    return "";
  });
  const changeMode = submit(async () => {
    await request("/demo/mode", { mode });
    return "Mode set to " + mode + ".";
  });
  const decide = submit(async () => {
    await request("/demo/payments/" + encodeURIComponent(shopRef), replay ? { delivery } : { status, delivery });
    await refresh();
    return "Payment updated.";
  });

  function select(payment: Payment) {
    setShopRef(payment.shopRef);
    setStatus(payment.status === "failed" ? "failed" : "confirmed");
    setDelivery(payment.status === "pending" ? "immediate" : "replay");
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <span className="brand">
            <svg className="brand-mark" viewBox="0 0 32 32" width="28" height="28" aria-hidden="true" focusable="false">
              <rect className="brand-mark-tile" x="1" y="1" width="30" height="30" rx="8" />
              <path className="brand-mark-frame" d="M10 8v16h12" />
              <path className="brand-mark-lines" d="M15 13h8M15 18.5h5" />
            </svg>
            <span className="brand-name">Ledgerline</span>
          </span>
          <span className="sandbox-badge">Sandbox<span className="sandbox-note"> · test data, no real money moves</span></span>
        </div>
      </header>
      <main className="console">
        <div className="page-head">
          <div>
            <h1>Sandbox payments</h1>
            <p className="lede">Mock payment operator for the Northwire demo store.</p>
          </div>
          {signedIn && (
            <button id="refresh" className="btn btn-secondary" onClick={() => refresh().catch((error) => setFeedback(describe(error)))}>
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
                <path d="M16 10a6 6 0 1 1-1.76-4.24M16 4v3.5h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Refresh payments
            </button>
          )}
        </div>
        <p id="feedback" role="status">{feedback}</p>
        <form id="login" className="panel login" hidden={signedIn} onSubmit={signIn}>
          <h2>Sign in to the sandbox</h2>
          <p className="hint">Operator console access for the demo environment.</p>
          <label className="field">Username <input name="username" defaultValue="admin" autoComplete="username" required /></label>
          <label className="field">Password <input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="btn btn-primary">Sign in</button>
        </form>
        <section id="controls" hidden={!signedIn}>
          <dl className="kpis">
            <div className="kpi kpi-total"><dt>All payments</dt><dd>{payments.length}</dd></div>
            {STATUSES.map(({ status, title }) => (
              <div key={status} className="kpi"><dt><span className={"dot dot-" + status} aria-hidden="true" />{title}</dt><dd>{countOf(payments, status)}</dd></div>
            ))}
          </dl>
          <div className="panels">
            <form id="mode" className="panel" onSubmit={changeMode}>
              <h2>Simulation</h2>
              <p className="hint">Auto settles new payments at once; manual holds them for you to resolve.</p>
              <div className="row">
                <label className="field">Mode <select name="mode" value={mode} onChange={(event) => setMode(event.target.value)}>
                  <option>auto</option><option>manual</option>
                </select></label>
                <button className="btn btn-secondary">Set mode</button>
              </div>
            </form>
            <form id="finish" className="panel" onSubmit={decide}>
              <h2>Resolve a payment</h2>
              <p className="hint">Pick a record below or paste its shop reference.</p>
              <label className="field field-wide">Shop reference <input name="ref" required value={shopRef} spellCheck={false} onChange={(event) => setShopRef(event.target.value)} /></label>
              <div className="row">
                <label className="field">Status <select name="status" value={status} disabled={replay} onChange={(event) => setStatus(event.target.value)}>
                  <option>confirmed</option><option>failed</option>
                </select></label>
                <label className="field">Delivery <select name="delivery" value={delivery} onChange={(event) => setDelivery(event.target.value)}>
                  <option>immediate</option><option>withheld</option><option>dropped</option><option>replay</option>
                </select></label>
                <button className="btn btn-primary">Apply</button>
              </div>
            </form>
          </div>
          <div className="panel records-panel">
            <h2>Payment records</h2>
            <div id="records">
              <table>
                <thead>
                  <tr><th>Shop reference</th><th>Payment ID</th><th className="num">Amount</th><th>Status</th><th>Delivery</th><th>Updated (UTC)</th></tr>
                </thead>
                <tbody>
                  {payments.map((payment) => (
                    <tr key={payment.shopRef}>
                      <td><button type="button" className="ref" onClick={() => select(payment)}>{payment.shopRef}</button></td>
                      <td className="mono">{payment.paymentId}</td>
                      <td className="num"><span className="usd">{usd(payment.amountCents)}</span> <span className="cents">{payment.amountCents}<span className="sr-only"> cents</span></span></td>
                      <td><span className={"pill pill-" + pillTone(payment.status)}>{payment.status}</span></td>
                      <td className="mono">{payment.delivery}</td><td className="mono time">{payment.updatedAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {payments.length === 0 && <p className="empty">No payments yet. They appear here when the shop starts a top-up.</p>}
          </div>
        </section>
      </main>
    </>
  );
}
