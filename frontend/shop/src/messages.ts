/**
 * The shop page's text in Russian and English. The English values are exactly the 001 and 002
 * strings, because the English browser tests match them.
 *
 * Text with values is a function. Numbers and money are passed raw (counts, cents) and each
 * dictionary formats them in its own language with the shared `money`, `number` and `plural`
 * helpers, so callers never format for the dictionary. Server codes are the exception: callers
 * resolve them with `codeLabel` and pass the label, because the fallback depends on the call site.
 */
import type { BaseMessages } from "../../shared/src/LangContext";
import { money, number, plural, wholeMoney, type Lang } from "../../shared/src/i18n";

/** API error codes the shop page can show as feedback. Each has a Russian sentence in `errors`. */
export const API_ERRORS = [
  "invalid_input", "invalid_credentials", "identity_mismatch", "forbidden", "unauthenticated", "invalid_origin",
  "run_busy", "run_not_found", "order_not_found", "key_conflict", "storage_unavailable", "insufficient_funds",
  "already_paid",
] as const;

/**
 * Every server code the shop page can display, by source. Each has a Russian label in `codes`.
 * messages.test.ts checks this list against schema.sql and Outcome.java.
 */
export const SERVER_CODES = [
  // Statuses (schema.sql CHECK lists). The attempt outcomes insufficient_funds and already_paid
  // come in through API_ERRORS below.
  "pending", "confirmed", "failed", "unpaid", "paid", "running", "interrupted", "completed", "completed_with_issues",
  // Entry sources (schema.sql).
  "notification", "reconciliation", "order",
  // Discrepancy and notification reasons (Outcome.java, Scan.java).
  "applied", "duplicate", "registration_pending", "invalid_reference", "unknown_reference", "owner_mismatch",
  "currency_mismatch", "amount_mismatch", "invalid_status", "payment_mismatch", "terminal_conflict", "invalid_record",
  // Run errors (Scan.java). "interrupted" and "storage_unavailable" are listed elsewhere.
  "scan_timeout", "operator_page_unavailable", "invalid_cursor",
  // API errors.
  ...API_ERRORS,
] as const;

export interface Messages extends BaseMessages {
  header: {
    searchLabel: string;
    searchPlaceholder: string;
    storeCredit: string;
    yourOrders: string;
    backOffice: string;
    signedInAs: (role: string) => string;
    signOut: string;
  };
  signIn: {
    title: string;
    intro: string;
    detail: string;
    username: string;
    password: string;
    submit: string;
    /** The storefront note's link to the sign-in page. */
    noteLink: string;
  };
  footer: {
    links: readonly string[];
    officeNote: string;
    storeNote: string;
  };
  store: {
    categories: string;
    all: string;
    kicker: string;
    browseAll: string;
    catalogTitle: string;
    /** "10 products", or "2 products in Audio" with the displayed category name. */
    count: (count: number, category: string | null) => string;
    /** The empty-state headline, with the trimmed query and the displayed category name. */
    nothingMatches: (query: string, category: string | null) => string;
    emptyHint: string;
    clearFilters: string;
    showcase: string;
    saveToWishlist: (name: string) => string;
    /** Screen-reader text around the rating: "Rated 4.7 out of 5, (1,284 reviews)". */
    rated: string;
    outOf5: string;
    /** The suffix after the review count, with its leading space. */
    reviews: (count: number) => string;
  };
  account: {
    ordersTitle: string;
    ordersNote: string;
    ordersEmptyBefore: string;
    ordersEmptyLink: string;
    ordersEmptyAfter: string;
    walletTitle: string;
    walletCaption: string;
    amountLabel: string;
    amountPlaceholder: string;
    /** The quick-amount button text for whole dollars: "$25" or "25 $". */
    quickAmount: (dollars: number) => string;
    /** What a quick amount types into the field: "25.00" or "25,00". */
    quickFill: (dollars: number) => string;
    addFunds: string;
    pay: (cents: number) => string;
    retryPay: string;
    topUpsTitle: string;
    attemptsTitle: string;
    historyTitle: string;
  };
  headings: {
    orders: readonly string[];
    topUps: readonly string[];
    attempts: readonly string[];
    entries: readonly string[];
    recovered: readonly string[];
    notificationIssues: readonly string[];
  };
  feedback: {
    amountInvalid: string;
    unknownOutcome: string;
    orderPaid: string;
    insufficientFunds: (missingCents: number) => string;
    /** `statusLabel` is `codeLabel(t, status)`; `status` picks the English verb. */
    topUp: (amountCents: number, status: string, statusLabel: string) => string;
    sessionChanged: string;
    signInFailed: string;
    signInError: string;
    refreshError: string;
    signOutError: string;
  };
  runs: {
    title: string;
    intro: string;
    rejectedTitle: string;
    runsTitle: string;
    start: string;
    started: (id: string) => string;
    startUnconfirmed: string;
    note: (shown: number, total: number) => string;
    startedAt: string;
    finishedAt: string;
    counts: (scanned: number, recovered: number, duplicates: number) => string;
    none: string;
  };
  noRecords: string;
  /** Server code labels. English is empty, so it keeps each call site's 001 fallback. */
  codes: Readonly<Record<string, string>>;
  /** Error feedback sentences. English is empty, so it keeps `sentence(code)`. */
  errors: Readonly<Record<string, string>>;
}

export const en: Messages = {
  title: "Northwire · Electronics",
  langGroup: "Language",
  header: {
    searchLabel: "Search products",
    searchPlaceholder: "Headphones, keyboards, lamps…",
    storeCredit: "Store credit",
    yourOrders: "Your orders",
    backOffice: "Back office",
    signedInAs: (role) => "Signed in as " + role,
    signOut: "Sign out",
  },
  signIn: {
    title: "Your Northwire account",
    intro: "Orders and store credit appear here after sign-in.",
    detail: "Pay for open orders from your balance and keep every top-up and receipt in one place.",
    username: "Username",
    password: "Password",
    submit: "Sign in",
    noteLink: "Sign in to see them",
  },
  footer: {
    links: ["Free delivery over $50", "30-day returns", "Two-year warranty", "Help centre"],
    officeNote: "Northwire is a demo store. Payments run against a mock operator.",
    storeNote: "Northwire is a demo store. Catalog items are for display only, and payments run against a mock operator.",
  },
  store: {
    categories: "Categories",
    all: "All",
    kicker: "Featured this week",
    browseAll: "Browse the full range",
    catalogTitle: "Shop the range",
    count: (count, category) =>
      number("en").format(count) + plural("en", count, { one: " product", other: " products" }) +
      (category ? " in " + category : ""),
    nothingMatches: (query, category) =>
      "Nothing matches" + (query ? " “" + query + "”" : "") + (category ? " in " + category : "") + ".",
    emptyHint: "Try another name, or browse everything we stock.",
    clearFilters: "Clear filters",
    showcase: "Showcase item",
    saveToWishlist: (name) => "Save " + name + " to wishlist",
    rated: "Rated ",
    outOf5: " out of 5,",
    reviews: (count) => plural("en", count, { one: " review", other: " reviews" }),
  },
  account: {
    ordersTitle: "Your orders",
    ordersNote: "Open orders are paid from your store credit.",
    ordersEmptyBefore: "No orders yet. ",
    ordersEmptyLink: "Browse the catalog",
    ordersEmptyAfter: " to see what we stock.",
    walletTitle: "Store credit",
    walletCaption: "Available balance",
    amountLabel: "Amount (USD)",
    amountPlaceholder: "100.00",
    quickAmount: (dollars) => "$" + dollars,
    quickFill: (dollars) => dollars + ".00",
    addFunds: "Add funds",
    pay: (cents) => "Pay " + money("en").format(cents / 100),
    retryPay: "Retry payment request",
    topUpsTitle: "Top-ups",
    attemptsTitle: "Payment attempts",
    historyTitle: "Balance history",
  },
  headings: {
    orders: ["Item", "Order ID", "Price", "Status", "Created", "Payment"],
    topUps: ["Top-up ID", "Amount", "Status", "Created"],
    attempts: ["Attempt ID", "Order ID", "Outcome", "Created"],
    entries: ["Entry ID", "Change", "Source", "Payment or order ID", "Run ID", "Created"],
    recovered: ["Entry ID", "Change", "Source", "Top-up ID", "Run ID", "Created", "Operator payment ID"],
    notificationIssues: ["Reason", "Top-up ID", "Operator payment ID", "Received"],
  },
  feedback: {
    amountInvalid: "Enter an amount from $0.01 to $10,000.00 with up to two decimal places.",
    unknownOutcome: "Could not confirm the outcome. Submit the same request to retry safely.",
    orderPaid: "Order paid.",
    insufficientFunds: (missingCents) =>
      "Insufficient funds. Add " + money("en").format(missingCents / 100) + " to pay for this order.",
    topUp: (amountCents, status, statusLabel) =>
      "Top-up of " + money("en").format(amountCents / 100) + (status === "failed" ? " has " : " is ") + statusLabel + ".",
    sessionChanged: "Your session changed. Sign in to continue.",
    signInFailed: "Sign-in failed.",
    signInError: "Could not sign in. Please try again.",
    refreshError: "Could not refresh. Retrying shortly.",
    signOutError: "Could not sign out. Please try again.",
  },
  runs: {
    title: "Reconciliation",
    intro: "Credits recovered from the payment operator, and notifications the shop refused.",
    rejectedTitle: "Rejected notifications",
    runsTitle: "Reconciliation runs",
    start: "Start reconciliation",
    started: (id) => "Run started · " + id,
    startUnconfirmed: "Could not confirm reconciliation started. Check the run history.",
    // English run numbers stay ungrouped, exactly as 001 showed them.
    note: (shown, total) =>
      "Showing " + shown + " of " + total + plural("en", total, { one: " run", other: " runs" }) +
      ": the latest, plus recent ones that recovered credits or had problems.",
    startedAt: "Started",
    finishedAt: "Finished",
    counts: (scanned, recovered, duplicates) =>
      scanned + " scanned · " + recovered + " recovered · " + duplicates + " already processed",
    none: "No runs yet.",
  },
  noRecords: "No records yet.",
  codes: {},
  errors: {},
};

const rub = (cents: number) => money("ru").format(cents / 100);
const count = (value: number) => number("ru").format(value);

export const ru: Messages = {
  title: "Northwire · Электроника",
  langGroup: "Язык",
  header: {
    searchLabel: "Поиск товаров",
    searchPlaceholder: "Наушники, клавиатуры, лампы…",
    storeCredit: "Ваш баланс",
    yourOrders: "Ваши заказы",
    backOffice: "Бэк-офис",
    signedInAs: (role) => "Вы вошли как " + role,
    signOut: "Выйти",
  },
  signIn: {
    title: "Ваш аккаунт Northwire",
    intro: "Заказы и баланс появятся здесь после входа.",
    detail: "Оплачивайте открытые заказы с баланса и храните все пополнения и чеки в одном месте.",
    username: "Имя пользователя",
    password: "Пароль",
    submit: "Войти",
    noteLink: "Войдите, чтобы увидеть их",
  },
  footer: {
    links: ["Бесплатная доставка от " + wholeMoney("ru").format(50), "Возврат в течение 30 дней", "Гарантия 2 года",
      "Справочный центр"],
    officeNote: "Northwire — демонстрационный магазин. Платежи проходят через тестового оператора.",
    storeNote: "Northwire — демонстрационный магазин. Товары каталога показаны только для примера, а платежи проходят через тестового оператора.",
  },
  store: {
    categories: "Категории",
    all: "Все",
    kicker: "Товар недели",
    browseAll: "Смотреть весь ассортимент",
    catalogTitle: "Каталог",
    count: (value, category) =>
      count(value) + plural("ru", value, { one: " товар", few: " товара", many: " товаров", other: " товара" }) +
      (category ? " в категории «" + category + "»" : ""),
    nothingMatches: (query, category) =>
      "Ничего не найдено" + (query ? " по запросу «" + query + "»" : "") +
      (category ? " в категории «" + category + "»" : "") + ".",
    emptyHint: "Попробуйте другое название или посмотрите весь ассортимент.",
    clearFilters: "Сбросить фильтры",
    showcase: "Только для витрины",
    saveToWishlist: (name) => "Добавить в избранное: " + name,
    rated: "Оценка ",
    outOf5: " из 5,",
    reviews: (value) => plural("ru", value, { one: " отзыв", few: " отзыва", many: " отзывов", other: " отзыва" }),
  },
  account: {
    ordersTitle: "Ваши заказы",
    ordersNote: "Открытые заказы оплачиваются с вашего баланса.",
    ordersEmptyBefore: "Заказов пока нет. ",
    ordersEmptyLink: "Откройте каталог",
    ordersEmptyAfter: ", чтобы посмотреть ассортимент.",
    walletTitle: "Ваш баланс",
    walletCaption: "Доступно",
    amountLabel: "Сумма (USD)",
    amountPlaceholder: "100,00",
    quickAmount: (dollars) => wholeMoney("ru").format(dollars),
    quickFill: (dollars) => dollars + ",00",
    addFunds: "Пополнить",
    pay: (cents) => "Оплатить " + rub(cents),
    retryPay: "Повторить запрос оплаты",
    topUpsTitle: "Пополнения",
    attemptsTitle: "Попытки оплаты",
    historyTitle: "История баланса",
  },
  headings: {
    orders: ["Товар", "ID заказа", "Цена", "Статус", "Создано", "Оплата"],
    topUps: ["ID пополнения", "Сумма", "Статус", "Создано"],
    attempts: ["ID попытки", "ID заказа", "Результат", "Создано"],
    entries: ["ID записи", "Изменение", "Источник", "ID платежа или заказа", "ID запуска", "Создано"],
    recovered: ["ID записи", "Изменение", "Источник", "ID пополнения", "ID запуска", "Создано", "ID платежа оператора"],
    notificationIssues: ["Причина", "ID пополнения", "ID платежа оператора", "Получено"],
  },
  feedback: {
    amountInvalid: "Введите сумму от " + rub(1) + " до " + rub(1_000_000) + ", не больше двух знаков после запятой.",
    unknownOutcome: "Не удалось подтвердить результат. Отправьте тот же запрос ещё раз — это безопасно.",
    orderPaid: "Заказ оплачен.",
    insufficientFunds: (missingCents) =>
      "Недостаточно средств. Пополните баланс на " + rub(missingCents) + ", чтобы оплатить этот заказ.",
    topUp: (amountCents, _status, statusLabel) => "Пополнение на " + rub(amountCents) + ": " + statusLabel + ".",
    sessionChanged: "Ваш сеанс изменился. Войдите, чтобы продолжить.",
    signInFailed: "Вход не выполнен.",
    signInError: "Не удалось войти. Попробуйте ещё раз.",
    refreshError: "Не удалось обновить данные. Скоро попробуем снова.",
    signOutError: "Не удалось выйти. Попробуйте ещё раз.",
  },
  runs: {
    title: "Сверка",
    intro: "Зачисления, восстановленные у платёжного оператора, и уведомления, которые магазин отклонил.",
    rejectedTitle: "Отклонённые уведомления",
    runsTitle: "Запуски сверки",
    start: "Начать сверку",
    started: (id) => "Запуск начат · " + id,
    startUnconfirmed: "Не удалось подтвердить начало сверки. Проверьте историю запусков.",
    // "из N" takes the genitive: "из 1 запуска", "из 2 запусков", "из 5 запусков".
    note: (shown, total) =>
      "Показано " + count(shown) + " из " + count(total) +
      plural("ru", total, { one: " запуска", few: " запусков", many: " запусков", other: " запуска" }) +
      ": последний и недавние, которые восстановили зачисления или завершились с проблемами.",
    startedAt: "Начат",
    finishedAt: "Завершён",
    counts: (scanned, recovered, duplicates) =>
      count(scanned) +
      plural("ru", scanned, { one: " платёж проверен", few: " платежа проверено", many: " платежей проверено", other: " платежа проверено" }) +
      " · " + count(recovered) +
      plural("ru", recovered, { one: " восстановлен", few: " восстановлено", many: " восстановлено", other: " восстановлено" }) +
      " · " + count(duplicates) +
      plural("ru", duplicates, { one: " уже обработан", few: " уже обработано", many: " уже обработано", other: " уже обработано" }),
    none: "Запусков пока нет.",
  },
  noRecords: "Записей пока нет.",
  codes: {
    pending: "в обработке",
    confirmed: "подтверждено",
    failed: "отклонено",
    unpaid: "не оплачен",
    paid: "оплачен",
    running: "выполняется",
    interrupted: "прерван",
    completed: "завершён",
    completed_with_issues: "завершён с проблемами",
    insufficient_funds: "недостаточно средств",
    already_paid: "уже оплачен",
    notification: "уведомление",
    reconciliation: "сверка",
    order: "заказ",
    applied: "зачислено",
    duplicate: "повтор",
    registration_pending: "регистрация не завершена",
    invalid_reference: "неверный номер платежа",
    unknown_reference: "неизвестный номер платежа",
    owner_mismatch: "другой владелец",
    currency_mismatch: "валюта не совпадает",
    amount_mismatch: "сумма не совпадает",
    invalid_status: "неверный статус",
    payment_mismatch: "платёж не совпадает",
    terminal_conflict: "конфликт итогового статуса",
    invalid_record: "неверная запись",
    scan_timeout: "время сканирования истекло",
    operator_page_unavailable: "страница оператора недоступна",
    invalid_cursor: "неверная позиция сканирования",
    invalid_input: "неверные данные",
    invalid_credentials: "неверные учётные данные",
    identity_mismatch: "пользователь не совпадает",
    forbidden: "доступ запрещён",
    unauthenticated: "требуется вход",
    invalid_origin: "недопустимый источник запроса",
    run_busy: "сверка уже выполняется",
    run_not_found: "запуск не найден",
    order_not_found: "заказ не найден",
    key_conflict: "конфликт ключа запроса",
    storage_unavailable: "хранилище недоступно",
  },
  errors: {
    invalid_input: "Неверные данные.",
    invalid_credentials: "Неверное имя пользователя или пароль.",
    identity_mismatch: "Пользователь не совпадает с текущим сеансом.",
    forbidden: "Доступ запрещён.",
    unauthenticated: "Требуется вход.",
    invalid_origin: "Недопустимый источник запроса.",
    run_busy: "Сверка уже выполняется.",
    run_not_found: "Запуск не найден.",
    order_not_found: "Заказ не найден.",
    key_conflict: "Этот запрос уже был отправлен с другими данными.",
    storage_unavailable: "Хранилище недоступно. Попробуйте позже.",
    insufficient_funds: "Недостаточно средств.",
    already_paid: "Заказ уже оплачен.",
  },
};

export const MESSAGES: Readonly<Record<Lang, Messages>> = { ru, en };
