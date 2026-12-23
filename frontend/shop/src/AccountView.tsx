import { useRef, useState, type FormEvent, type RefObject } from "react";
import type { Lang } from "../../shared/src/i18n";
import type { Account, Attempt, Entry, Order, Request, TopUp } from "./api";
import { ProductArt } from "./art";
import { productForOrder, productName } from "./catalog";
import { Feedback, Reference, Status, Table, Timestamp, useSay, type Row, type Say } from "./components";
import { codeLabel, errorSentence, parseCents, signed, topUpMessage, usd } from "./format";
import { hasIntent, submitIntent } from "./intents";
import { useLang } from "./lang";
import type { Messages } from "./messages";

const QUICK_AMOUNTS = [25, 50, 100];

/** The wording a Pay button had when it was pressed. */
type PayWording = "pay" | "retry";

export const entryRow = (item: Entry, t: Messages, lang: Lang): Row => ({
  key: item.id,
  cells: [
    <Reference id={item.id} />, signed(item.deltaCents, lang), codeLabel(t, item.source),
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
  const { lang, t } = useLang();
  const [topUpFeedback, setTopUpFeedback] = useSay();
  const [startedTopUp, setStartedTopUp] = useState<TopUp>();
  const [adding, setAdding] = useState(false);
  const [orderFeedback, setOrderFeedback] = useSay();
  // Keeps each button's wording while its request is on the way, worded in the current language.
  const [paying, setPaying] = useState<ReadonlyMap<string, PayWording>>(new Map());
  const amount = useRef<HTMLInputElement>(null);

  const currentTopUp = startedTopUp && (account?.topUps.find((item) => item.id === startedTopUp.id) ?? startedTopUp);

  async function addFunds(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const cents = parseCents(String(new FormData(form).get("amount")));
    const say = (message: Say) => {
      setStartedTopUp(undefined);
      setTopUpFeedback(message);
    };
    if (cents === null) {
      say((t) => t.feedback.amountInvalid);
      return;
    }
    setAdding(true);
    try {
      const reply = await submitIntent<TopUp>(request, user, "/api/top-ups", { amountCents: cents }, "top-up:" + cents);
      if (reply === "unknown") say((t) => t.feedback.unknownOutcome);
      else if (reply !== "denied") {
        if (reply.ok) {
          form.reset();
          setStartedTopUp(reply.data as TopUp);
        } else {
          const code = reply.data.error;
          say((t) => errorSentence(t, code));
        }
      }
      await refresh();
    } finally {
      setAdding(false);
    }
  }

  async function pay(order: Order, button: HTMLButtonElement, wording: PayWording) {
    const focused = document.activeElement === button;
    setPaying((current) => new Map(current).set(order.id, wording));
    const reply = await submitIntent<Attempt>(
      request, user, "/api/orders/" + encodeURIComponent(order.id) + "/pay", {}, order.id);
    if (reply === "unknown") setOrderFeedback((t) => t.feedback.unknownOutcome);
    else if (reply !== "denied") {
      const code = reply.data.error;
      setOrderFeedback(reply.ok ? (t) => t.feedback.orderPaid : (t) => errorSentence(t, code));
    }
    setPaying((current) => {
      const rest = new Map(current);
      rest.delete(order.id);
      return rest;
    });
    await refresh();
    const missing = order.amountCents - (latest.current?.balanceCents ?? order.amountCents);
    if (typeof reply === "object" && reply.data.error === "insufficient_funds" && missing > 0) {
      setOrderFeedback((t) => t.feedback.insufficientFunds(missing));
    }
    // Disabling the button dropped the focus. Give it back unless the shopper moved on.
    if (focused && document.activeElement === document.body) button.focus({ preventScroll: true });
  }

  function payButton(order: Order) {
    const retry = hasIntent(user, order.id);
    if (order.status !== "unpaid" && !retry) return null;
    const wording = paying.get(order.id) ?? (retry ? "retry" : "pay");
    return (
      <button disabled={paying.has(order.id)} onClick={(event) => pay(order, event.currentTarget, wording)}>
        {wording === "retry" ? t.account.retryPay : t.account.pay(order.amountCents)}
      </button>
    );
  }

  function setAmount(value: string) {
    if (amount.current) amount.current.value = value;
  }

  return (
    <>
      <div className="account-grid">
        <section className="panel orders-panel" aria-labelledby="orders-title">
          <div className="panel-head">
            <h2 id="orders-title" className="section-title">{t.account.ordersTitle}</h2>
            <p className="panel-note">{t.account.ordersNote}</p>
          </div>
          <Table id="orders" headings={t.headings.orders}
            empty={<p className="empty-note">{t.account.ordersEmptyBefore}<a href="#catalog">{t.account.ordersEmptyLink}</a>{t.account.ordersEmptyAfter}</p>}
            rows={account?.orders.map((item) => ({
              key: item.id,
              cells: [<OrderProduct orderId={item.id} />, <Reference id={item.id} />, usd(item.amountCents, lang),
                <Status value={item.status} />, <Timestamp value={item.createdAt} />, payButton(item)],
            }))} />
          <Feedback id="order-feedback" say={orderFeedback} />
        </section>
        <section className="wallet" aria-labelledby="wallet-title">
          <h2 id="wallet-title">{t.account.walletTitle}</h2>
          <p className="wallet-caption">{t.account.walletCaption}</p>
          <output id="balance">{account && usd(account.balanceCents, lang)}</output>
          <form id="top-up" noValidate onSubmit={addFunds}>
            <label>{t.account.amountLabel} <input ref={amount} name="amount" inputMode="decimal" placeholder={t.account.amountPlaceholder} /></label>
            <div className="quick-amounts">
              {QUICK_AMOUNTS.map((value) => (
                <button key={value} type="button" className="quick" onClick={() => setAmount(t.account.quickFill(value))}>
                  {t.account.quickAmount(value)}
                </button>
              ))}
            </div>
            <button className="add-funds" disabled={adding}>{t.account.addFunds}</button>
          </form>
          <Feedback id="top-up-feedback" say={currentTopUp ? () => topUpMessage(currentTopUp, lang) : topUpFeedback} />
        </section>
      </div>
      <section className="panel">
        <h2>{t.account.topUpsTitle}</h2>
        <Table id="top-ups" headings={t.headings.topUps}
          rows={account?.topUps.map((item) => ({
            key: item.id,
            cells: [<Reference id={item.id} />, usd(item.amountCents, lang), <Status value={item.status} />, <Timestamp value={item.createdAt} />],
          }))} />
      </section>
      <section className="panel">
        <h2>{t.account.attemptsTitle}</h2>
        <Table id="attempts" headings={t.headings.attempts}
          rows={account?.attempts.map((item) => ({
            key: item.id,
            cells: [<Reference id={item.id} />, <OrderReference orderId={item.orderId} />, <Status value={item.status} />,
              <Timestamp value={item.createdAt} />],
          }))} />
      </section>
      <section className="panel">
        <h2>{t.account.historyTitle}</h2>
        <Table id="entries" headings={t.headings.entries} rows={account?.entries.map((item) => accountEntryRow(item, t, lang))} />
      </section>
    </>
  );
}

/** The picture and name an order is shown as. Mock data: the server knows only the order. */
function OrderProduct({ orderId }: { orderId: string }) {
  const { lang } = useLang();
  const product = productForOrder(orderId);
  return (
    <span className="order-product">
      <ProductArt kind={product.art} tint={product.tint} className="art-small" />
      <span className="order-product-name">{productName(product, lang)}</span>
    </span>
  );
}

/** An order reference with the product it is shown as. */
function OrderReference({ orderId }: { orderId?: string }) {
  const { lang } = useLang();
  if (!orderId) return null;
  return (
    <span className="order-ref">
      <span className="order-ref-name">{productName(productForOrder(orderId), lang)}</span> <Reference id={orderId} />
    </span>
  );
}

/** Like entryRow, but names the product next to an order reference. RunsView keeps entryRow. */
function accountEntryRow(item: Entry, t: Messages, lang: Lang): Row {
  const row = entryRow(item, t, lang);
  if (!item.orderId || item.topUpId) return row;
  const cells = [...row.cells];
  cells[3] = <OrderReference orderId={item.orderId} />;
  return { key: row.key, cells };
}
