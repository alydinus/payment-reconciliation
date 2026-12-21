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
      <h1>Mock payment operator</h1>
      <form id="login" hidden={signedIn} onSubmit={signIn}>
        <label>Username <input name="username" defaultValue="admin" autoComplete="username" required /></label>
        <label>Password <input name="password" type="password" autoComplete="current-password" required /></label>
        <button>Sign in</button>
      </form>
      <section id="controls" hidden={!signedIn}>
        <form id="mode" onSubmit={changeMode}>
          <label>Mode <select name="mode" value={mode} onChange={(event) => setMode(event.target.value)}>
            <option>auto</option><option>manual</option>
          </select></label>
          <button>Set mode</button>
        </form>
        <form id="finish" onSubmit={decide}>
          <label>Shop reference <input name="ref" required value={shopRef} onChange={(event) => setShopRef(event.target.value)} /></label>
          <label>Status <select name="status" value={status} disabled={replay} onChange={(event) => setStatus(event.target.value)}>
            <option>confirmed</option><option>failed</option>
          </select></label>
          <label>Delivery <select name="delivery" value={delivery} onChange={(event) => setDelivery(event.target.value)}>
            <option>immediate</option><option>withheld</option><option>dropped</option><option>replay</option>
          </select></label>
          <button>Apply</button>
        </form>
        <button id="refresh" onClick={() => refresh().catch((error) => setFeedback(describe(error)))}>Refresh payments</button>
        <div id="records">
          <table>
            <thead>
              <tr><th>Shop reference</th><th>Payment ID</th><th>Amount (USD cents)</th><th>Status</th><th>Delivery</th><th>Updated (UTC)</th></tr>
            </thead>
            <tbody>
              {payments.map((payment) => (
                <tr key={payment.shopRef}>
                  <td><button type="button" onClick={() => select(payment)}>{payment.shopRef}</button></td>
                  <td>{payment.paymentId}</td><td>{payment.amountCents}</td><td>{payment.status}</td>
                  <td>{payment.delivery}</td><td>{payment.updatedAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p id="feedback" role="status">{feedback}</p>
    </>
  );
}
