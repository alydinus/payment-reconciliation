import { useRef, useState, type FormEvent, type RefObject } from "react";
import type { Account, Attempt, Entry, Order, Request, TopUp } from "./api";
import { ProductArt } from "./art";
import { productForOrder } from "./catalog";
import { Feedback, Reference, Status, Table, Timestamp, type Row } from "./components";
import { label, parseCents, sentence, signed, topUpMessage, usd } from "./format";
import { hasIntent, submitIntent, UNKNOWN_OUTCOME } from "./intents";

const QUICK_AMOUNTS = [25, 50, 100];
const ENTRY_HEADINGS = ["Entry ID", "Change", "Source", "Payment or order ID", "Run ID", "Created"];

export const entryRow = (item: Entry): Row => ({
  key: item.id,
  cells: [
    <Reference id={item.id} />, signed(item.deltaCents), label(item.source),
    <Reference id={item.topUpId ?? item.orderId} />, <Reference id={item.runId} />, <Timestamp value={item.createdAt} />,
  ],
});

interface Props {
  user: string;
  account?: Account;
  /** The newest account, readable after an await without waiting for a render. */
  latest: RefObject<Account | undefined>;
  request: Request;
  refresh: () => Promise<void>;
}

export function AccountView({ user, account, latest, request, refresh }: Props) {
  const [topUpFeedback, setTopUpFeedback] = useState("");
  const [startedTopUp, setStartedTopUp] = useState<TopUp>();
  const [adding, setAdding] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState("");
  // Keeps each button's wording while its request is on the way.
  const [paying, setPaying] = useState<ReadonlyMap<string, string>>(new Map());
  const amount = useRef<HTMLInputElement>(null);

  const currentTopUp = startedTopUp && (account?.topUps.find((item) => item.id === startedTopUp.id) ?? startedTopUp);

  async function addFunds(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const cents = parseCents(String(new FormData(form).get("amount")));
    const say = (message: string) => {
      setStartedTopUp(undefined);
      setTopUpFeedback(message);
    };
    if (cents === null) {
      say("Enter an amount from $0.01 to $10,000.00 with up to two decimal places.");
      return;
    }
    setAdding(true);
    try {
      const reply = await submitIntent<TopUp>(request, user, "/api/top-ups", { amountCents: cents }, "top-up:" + cents);
      if (reply === "unknown") say(UNKNOWN_OUTCOME);
      else if (reply !== "denied") {
        if (reply.ok) {
          form.reset();
          setStartedTopUp(reply.data as TopUp);
        } else say(sentence(reply.data.error));
      }
      await refresh();
    } finally {
      setAdding(false);
    }
  }

  async function pay(order: Order, button: HTMLButtonElement) {
    const focused = document.activeElement === button;
    setPaying((current) => new Map(current).set(order.id, button.textContent ?? ""));
    const reply = await submitIntent<Attempt>(
      request, user, "/api/orders/" + encodeURIComponent(order.id) + "/pay", {}, order.id);
    if (reply === "unknown") setOrderFeedback(UNKNOWN_OUTCOME);
    else if (reply !== "denied") setOrderFeedback(reply.ok ? "Order paid." : sentence(reply.data.error));
    setPaying((current) => {
      const rest = new Map(current);
      rest.delete(order.id);
      return rest;
    });
    await refresh();
    const missing = order.amountCents - (latest.current?.balanceCents ?? order.amountCents);
    if (typeof reply === "object" && reply.data.error === "insufficient_funds" && missing > 0) {
      setOrderFeedback("Insufficient funds. Add " + usd(missing) + " to pay for this order.");
    }
    // Disabling the button dropped the focus. Give it back unless the shopper moved on.
    if (focused && document.activeElement === document.body) button.focus({ preventScroll: true });
  }

  function payButton(order: Order) {
    const retry = hasIntent(user, order.id);
    if (order.status !== "unpaid" && !retry) return null;
    const wording = paying.get(order.id) ?? (retry ? "Retry payment request" : "Pay " + usd(order.amountCents));
    return <button disabled={paying.has(order.id)} onClick={(event) => pay(order, event.currentTarget)}>{wording}</button>;
  }

  function setAmount(value: string) {
    if (amount.current) amount.current.value = value;
  }

  return (
    <>
      <div className="account-grid">
        <section className="panel orders-panel" aria-labelledby="orders-title">
          <div className="panel-head">
            <h2 id="orders-title" className="section-title">Your orders</h2>
            <p className="panel-note">Open orders are paid from your store credit.</p>
          </div>
          <Table id="orders" headings={["Item", "Order ID", "Price", "Status", "Created", "Payment"]}
            empty={<p className="empty-note">No orders yet. <a href="#catalog">Browse the catalog</a> to see what we stock.</p>}
            rows={account?.orders.map((item) => ({
              key: item.id,
              cells: [<OrderProduct orderId={item.id} />, <Reference id={item.id} />, usd(item.amountCents),
                <Status value={item.status} />, <Timestamp value={item.createdAt} />, payButton(item)],
            }))} />
          <Feedback id="order-feedback">{orderFeedback}</Feedback>
        </section>
        <section className="wallet" aria-labelledby="wallet-title">
          <h2 id="wallet-title">Store credit</h2>
          <p className="wallet-caption">Available balance</p>
          <output id="balance">{account && usd(account.balanceCents)}</output>
          <form id="top-up" noValidate onSubmit={addFunds}>
            <label>Amount (USD) <input ref={amount} name="amount" inputMode="decimal" placeholder="100.00" /></label>
            <div className="quick-amounts">
              {QUICK_AMOUNTS.map((value) => (
                <button key={value} type="button" className="quick" onClick={() => setAmount(value + ".00")}>{"$" + value}</button>
              ))}
            </div>
            <button className="add-funds" disabled={adding}>Add funds</button>
          </form>
          <Feedback id="top-up-feedback">{currentTopUp ? topUpMessage(currentTopUp) : topUpFeedback}</Feedback>
        </section>
      </div>
      <section className="panel">
        <h2>Top-ups</h2>
        <Table id="top-ups" headings={["Top-up ID", "Amount", "Status", "Created"]}
          rows={account?.topUps.map((item) => ({
            key: item.id,
            cells: [<Reference id={item.id} />, usd(item.amountCents), <Status value={item.status} />, <Timestamp value={item.createdAt} />],
          }))} />
      </section>
      <section className="panel">
        <h2>Payment attempts</h2>
        <Table id="attempts" headings={["Attempt ID", "Order ID", "Outcome", "Created"]}
          rows={account?.attempts.map((item) => ({
            key: item.id,
            cells: [<Reference id={item.id} />, <OrderReference orderId={item.orderId} />, <Status value={item.status} />,
              <Timestamp value={item.createdAt} />],
          }))} />
      </section>
      <section className="panel">
        <h2>Balance history</h2>
        <Table id="entries" headings={ENTRY_HEADINGS} rows={account?.entries.map(accountEntryRow)} />
      </section>
    </>
  );
}

/** The picture and name an order is shown as. Mock data: the server knows only the order. */
function OrderProduct({ orderId }: { orderId: string }) {
  const product = productForOrder(orderId);
  return (
    <span className="order-product">
      <ProductArt kind={product.art} tint={product.tint} className="art-small" />
      <span className="order-product-name">{product.name}</span>
    </span>
  );
}

/** An order reference with the product it is shown as. */
function OrderReference({ orderId }: { orderId?: string }) {
  if (!orderId) return null;
  return (
    <span className="order-ref">
      <span className="order-ref-name">{productForOrder(orderId).name}</span> <Reference id={orderId} />
    </span>
  );
}

/** Like entryRow, but names the product next to an order reference. RunsView keeps entryRow. */
function accountEntryRow(item: Entry): Row {
  const row = entryRow(item);
  if (!item.orderId || item.topUpId) return row;
  const cells = [...row.cells];
  cells[3] = <OrderReference orderId={item.orderId} />;
  return { key: row.key, cells };
}
