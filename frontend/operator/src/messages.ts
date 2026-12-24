import { ownValue, plural, type Lang } from "../../shared/src/i18n";
import type { BaseMessages } from "../../shared/src/LangContext";

/** The payment statuses with their own pill colour and KPI tile, in display order. */
export type KnownStatus = "pending" | "confirmed" | "failed";

/** Every server code the operator page can show, by where it comes from. */
export const OPERATOR_CODES = {
  errors: [
    "unauthorized", "invalid_input", "invalid_transition", "not_found", "storage_unavailable",
    "invalid_mode", "invalid_delivery", "forbidden",
  ],
  statuses: ["pending", "confirmed", "failed"],
  delivery: ["immediate", "withheld", "dropped", "replay"],
  modes: ["auto", "manual"],
} as const;

export interface Messages extends BaseMessages {
  sandbox: string;
  /** Follows the badge text, so it starts with its own separator. */
  sandboxNote: string;
  heading: string;
  lede: string;
  refresh: string;
  signInHeading: string;
  signInHint: string;
  username: string;
  password: string;
  signIn: string;
  allPayments: string;
  /** KPI titles. */
  statusTitles: Readonly<Record<KnownStatus, string>>;
  simulation: string;
  simulationHint: string;
  mode: string;
  setMode: string;
  resolveHeading: string;
  resolveHint: string;
  shopRef: string;
  status: string;
  delivery: string;
  apply: string;
  recordsHeading: string;
  columns: Readonly<{ shopRef: string; paymentId: string; amount: string; status: string; delivery: string; updated: string }>;
  /** The screen-reader suffix after a count of cents, with its leading space. */
  cents: (count: number) => string;
  empty: string;
  paymentUpdated: string;
  /** Takes the mode as already worded for this language. */
  modeSet: (mode: string) => string;
  /** A reply that was lost, or that is not a JSON error with a code. Never the browser's own text. */
  network: string;
  /** Error sentences by server error code. An unknown code is shown raw. */
  errors: Readonly<Record<string, string>>;
  /**
   * Status, delivery and mode labels by code. English leaves it empty on purpose, so it keeps
   * showing the raw code as it does today. An unknown code is shown raw in both languages.
   */
  codes: Readonly<Record<string, string>>;
}

export const en: Messages = {
  title: "Ledgerline Sandbox · Payments",
  langGroup: "Language",
  sandbox: "Sandbox",
  sandboxNote: " · test data, no real money moves",
  heading: "Sandbox payments",
  lede: "Mock payment operator for the Northwire demo store.",
  refresh: "Refresh payments",
  signInHeading: "Sign in to the sandbox",
  signInHint: "Operator console access for the demo environment.",
  username: "Username",
  password: "Password",
  signIn: "Sign in",
  allPayments: "All payments",
  statusTitles: { pending: "Pending", confirmed: "Confirmed", failed: "Failed" },
  simulation: "Simulation",
  simulationHint: "Auto settles new payments at once; manual holds them for you to resolve.",
  mode: "Mode",
  setMode: "Set mode",
  resolveHeading: "Resolve a payment",
  resolveHint: "Pick a record below or paste its shop reference.",
  shopRef: "Shop reference",
  status: "Status",
  delivery: "Delivery",
  apply: "Apply",
  recordsHeading: "Payment records",
  columns: {
    shopRef: "Shop reference", paymentId: "Payment ID", amount: "Amount",
    status: "Status", delivery: "Delivery", updated: "Updated (UTC)",
  },
  // Today's text for every count, so English keeps its exact output.
  cents: () => " cents",
  empty: "No payments yet. They appear here when the shop starts a top-up.",
  paymentUpdated: "Payment updated.",
  modeSet: (mode) => "Mode set to " + mode + ".",
  network: "The operator's reply did not arrive or could not be read. Try again.",
  errors: {
    unauthorized: "Sign-in failed or expired. Sign in again.",
    invalid_input: "Check the shop reference and the selected values.",
    invalid_transition: "The payment's current state does not allow this change.",
    not_found: "No payment has this shop reference.",
    storage_unavailable: "The operator is temporarily unavailable. Try again.",
    invalid_mode: "This mode is not supported. Choose auto or manual.",
    invalid_delivery: "This delivery option is not supported.",
    forbidden: "The request was refused. Open the console at its own address and try again.",
  },
  codes: {},
};

export const ru: Messages = {
  title: "Песочница Ledgerline · Платежи",
  langGroup: "Язык",
  sandbox: "Песочница",
  sandboxNote: " · тестовые данные, реальные деньги не списываются",
  heading: "Платежи песочницы",
  lede: "Имитация платёжного оператора для демо-магазина Northwire.",
  refresh: "Обновить платежи",
  signInHeading: "Вход в песочницу",
  signInHint: "Доступ к консоли оператора демо-среды.",
  username: "Имя пользователя",
  password: "Пароль",
  signIn: "Войти",
  allPayments: "Все платежи",
  statusTitles: { pending: "Ожидают", confirmed: "Подтверждены", failed: "Отклонены" },
  simulation: "Симуляция",
  simulationHint: "В автоматическом режиме новые платежи проводятся сразу, в ручном ждут вашего решения.",
  mode: "Режим",
  setMode: "Сменить режим",
  resolveHeading: "Решение по платежу",
  resolveHint: "Выберите запись ниже или вставьте её номер в магазине.",
  shopRef: "Номер в магазине",
  status: "Статус",
  delivery: "Доставка",
  apply: "Применить",
  recordsHeading: "Записи платежей",
  columns: {
    shopRef: "Номер в магазине", paymentId: "ID платежа", amount: "Сумма",
    status: "Статус", delivery: "Доставка", updated: "Обновлено (UTC)",
  },
  cents: (count) => " " + plural("ru", count, { one: "цент", few: "цента", many: "центов", other: "цента" }),
  empty: "Платежей пока нет. Они появятся, когда магазин начнёт пополнение.",
  paymentUpdated: "Платёж обновлён.",
  modeSet: (mode) => "Режим изменён: " + mode + ".",
  network: "Ответ оператора не пришёл или не читается. Попробуйте ещё раз.",
  errors: {
    unauthorized: "Вход не выполнен или сеанс истёк. Войдите снова.",
    invalid_input: "Проверьте номер в магазине и выбранные значения.",
    invalid_transition: "Текущее состояние платежа не допускает это изменение.",
    not_found: "Платежа с таким номером в магазине нет.",
    storage_unavailable: "Оператор временно недоступен. Попробуйте ещё раз.",
    invalid_mode: "Такой режим не поддерживается. Выберите автоматический или ручной.",
    invalid_delivery: "Такой вариант доставки не поддерживается.",
    forbidden: "Запрос отклонён. Откройте консоль по её собственному адресу и попробуйте ещё раз.",
  },
  codes: {
    pending: "ожидает",
    confirmed: "подтверждён",
    failed: "отклонён",
    immediate: "сразу",
    withheld: "задержано",
    dropped: "потеряно",
    replay: "повтор",
    auto: "авто",
    manual: "ручной",
  },
};

export const MESSAGES: Readonly<Record<Lang, Messages>> = { ru, en };

/** A code worded for the language, or the raw code, as the page shows it today. */
export const codeLabel = (t: Messages, code: string) => ownValue(t.codes, code) ?? code;

/** The error sentence for a code, or the raw code. */
export const describeCode = (t: Messages, code: string) => ownValue(t.errors, code) ?? code;
