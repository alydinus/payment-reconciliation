import { useCallback, useEffect, useState, type FormEvent } from "react";
import { money } from "../../shared/src/i18n";
import { useSay, type Say as SharedSay } from "../../shared/src/LangContext";
import { LangSwitcher, useLang } from "./lang";
import { OPERATOR_CODES, codeLabel, describeCode, type KnownStatus, type Messages } from "./messages";

interface Payment {
  shopRef: string; paymentId: string; amountCents: number; status: string; delivery?: string; updatedAt: string;
}

type Say = SharedSay<Messages>;

/** A JSON error reply with its server code. */
class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

/** A lost reply, or one that is not the JSON the page expects. */
class NetworkError extends Error {}

/** Server codes are worded by code; anything else gets the network message, never the browser's or the parser's text. */
const describe = (error: unknown): Say =>
  error instanceof ApiError ? (t) => describeCode(t, error.code) : (t) => t.network;

const isSignedOut = (error: unknown) => error instanceof ApiError && error.status === 401;

async function request<T>(url: string, payload?: object): Promise<T> {
  let response: Response;
  let data: unknown;
  try {
    response = await fetch(url, payload && {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    if (response.status === 204) return undefined as T;
    data = await response.json();
  } catch {
    throw new NetworkError();
  }
  if (response.ok) return data as T;
  const code = (data as { error?: unknown } | null)?.error;
  if (typeof code !== "string") throw new NetworkError();
  throw new ApiError(response.status, code);
}

// The statuses with their own pill colour and KPI tile, in display order.
const STATUSES: readonly KnownStatus[] = OPERATOR_CODES.statuses;
const KNOWN = new Set<string>(STATUSES);
// The final statuses an operator can choose.
const DECISIONS = ["confirmed", "failed"] as const;
const pillTone = (status: string) => (KNOWN.has(status) ? status : "other");

// Display only: tallies the records already on the page.
const countOf = (payments: Payment[], status: string) => payments.filter((payment) => payment.status === status).length;

export function App() {
  const { lang, t } = useLang();
  const usd = (cents: number) => money(lang).format(cents / 100);
  const [signedIn, setSignedIn] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [mode, setMode] = useState("auto");
  const [shopRef, setShopRef] = useState("");
  const [status, setStatus] = useState("confirmed");
  const [delivery, setDelivery] = useState("immediate");
  const [feedback, setFeedback] = useSay<Messages>();
  // A replay repeats the payment's existing status, so there is nothing to choose.
  const replay = delivery === "replay";

  // Any 401 means the session is gone: back to the sign-in form, with the reason.
  const fail = useCallback((error: unknown) => {
    if (isSignedOut(error)) {
      setSignedIn(false);
      setPayments([]);
    }
    setFeedback(describe(error));
  }, [setFeedback]);

  const refresh = useCallback(async () => {
    const view = await request<{ payments: Payment[]; mode: string }>("/demo/payments");
    setPayments(view.payments);
    setMode(view.mode);
    setSignedIn(true);
  }, []);

  useEffect(() => {
    // Not being signed in yet is the normal start, so it shows the form without an error.
    refresh().catch((error: unknown) => {
      if (!isSignedOut(error)) fail(error);
    });
  }, [refresh, fail]);

  const submit = (action: (form: HTMLFormElement) => Promise<Say | null>) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    setFeedback(null);
    try {
      setFeedback(await action(form));
    } catch (error) {
      fail(error);
    }
  };

  const signIn = submit(async (form) => {
    await request("/login", Object.fromEntries(new FormData(form)));
    form.reset();
    await refresh();
    return null;
  });
  const changeMode = submit(async () => {
    await request("/demo/mode", { mode });
    return (t) => t.modeSet(codeLabel(t, mode));
  });
  const decide = submit(async () => {
    await request("/demo/payments/" + encodeURIComponent(shopRef), replay ? { delivery } : { status, delivery });
    await refresh();
    return (t) => t.paymentUpdated;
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
          <div className="topbar-end">
            <span className="sandbox-badge">{t.sandbox}<span className="sandbox-note">{t.sandboxNote}</span></span>
            <LangSwitcher />
          </div>
        </div>
      </header>
      <main className="console">
        <div className="page-head">
          <div>
            <h1>{t.heading}</h1>
            <p className="lede">{t.lede}</p>
          </div>
          {signedIn && (
            <button id="refresh" className="btn btn-secondary" onClick={() => refresh().catch(fail)}>
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
                <path d="M16 10a6 6 0 1 1-1.76-4.24M16 4v3.5h-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {t.refresh}
            </button>
          )}
        </div>
        <p id="feedback" role="status">{feedback?.(t)}</p>
        <form id="login" className="panel login" hidden={signedIn} onSubmit={signIn}>
          <h2>{t.signInHeading}</h2>
          <p className="hint">{t.signInHint}</p>
          <label className="field">{t.username} <input name="username" defaultValue="admin" autoComplete="username" required /></label>
          <label className="field">{t.password} <input name="password" type="password" autoComplete="current-password" required /></label>
          <button className="btn btn-primary">{t.signIn}</button>
        </form>
        <section id="controls" hidden={!signedIn}>
          <dl className="kpis">
            <div className="kpi kpi-total"><dt>{t.allPayments}</dt><dd>{payments.length}</dd></div>
            {STATUSES.map((status) => (
              <div key={status} className="kpi"><dt><span className={"dot dot-" + status} aria-hidden="true" />{t.statusTitles[status]}</dt><dd>{countOf(payments, status)}</dd></div>
            ))}
          </dl>
          <div className="panels">
            <form id="mode" className="panel" onSubmit={changeMode}>
              <h2>{t.simulation}</h2>
              <p className="hint">{t.simulationHint}</p>
              <div className="row">
                <label className="field">{t.mode} <select name="mode" value={mode} onChange={(event) => setMode(event.target.value)}>
                  {OPERATOR_CODES.modes.map((value) => <option key={value} value={value}>{codeLabel(t, value)}</option>)}
                </select></label>
                <button className="btn btn-secondary">{t.setMode}</button>
              </div>
            </form>
            <form id="finish" className="panel" onSubmit={decide}>
              <h2>{t.resolveHeading}</h2>
              <p className="hint">{t.resolveHint}</p>
              <label className="field field-wide">{t.shopRef} <input name="ref" required value={shopRef} spellCheck={false} onChange={(event) => setShopRef(event.target.value)} /></label>
              <div className="row">
                <label className="field">{t.status} <select name="status" value={status} disabled={replay} onChange={(event) => setStatus(event.target.value)}>
                  {DECISIONS.map((value) => <option key={value} value={value}>{codeLabel(t, value)}</option>)}
                </select></label>
                <label className="field">{t.delivery} <select name="delivery" value={delivery} onChange={(event) => setDelivery(event.target.value)}>
                  {OPERATOR_CODES.delivery.map((value) => <option key={value} value={value}>{codeLabel(t, value)}</option>)}
                </select></label>
                <button className="btn btn-primary">{t.apply}</button>
              </div>
            </form>
          </div>
          <div className="panel records-panel">
            <h2>{t.recordsHeading}</h2>
            <div id="records">
              <table>
                <thead>
                  <tr>
                    <th>{t.columns.shopRef}</th><th>{t.columns.paymentId}</th><th className="num">{t.columns.amount}</th>
                    <th>{t.columns.status}</th><th>{t.columns.delivery}</th><th>{t.columns.updated}</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((payment) => (
                    <tr key={payment.shopRef}>
                      <td><button type="button" className="ref" onClick={() => select(payment)}>{payment.shopRef}</button></td>
                      <td className="mono">{payment.paymentId}</td>
                      <td className="num"><span className="usd">{usd(payment.amountCents)}</span> <span className="cents">{payment.amountCents}<span className="sr-only">{t.cents(payment.amountCents)}</span></span></td>
                      <td><span className={"pill pill-" + pillTone(payment.status)}>{codeLabel(t, payment.status)}</span></td>
                      <td className="mono">{payment.delivery && codeLabel(t, payment.delivery)}</td><td className="mono time">{payment.updatedAt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {payments.length === 0 && <p className="empty">{t.empty}</p>}
          </div>
        </section>
      </main>
    </>
  );
}
