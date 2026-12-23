# 003 · Implementation plan

**Approved** · 2026-12-23 · [Requirements](spec.md)

## Architecture

The change is frontend only, under `frontend/**`, plus Playwright setup and a new browser test file. No Java, schema, seed or HTTP contract changes. The session, polling, intent and idempotency logic of 001 and 002 stays as it is. Only the text it shows changes.

No i18n library. Two pages with about 200 strings, two languages and no lazy loading do not need one. A typed dictionary and `Intl` cover the needs and add no dependency (NFR-2).

### Modules

| File | Role |
|---|---|
| `frontend/shared/src/i18n.ts` (new) | Pure, no DOM in its core. `type Lang = "ru" \| "en"`, `LANGS`, `DEFAULT_LANG = "ru"`, `LANG_KEY = "ui-lang"`. `readLang(getStorage)` takes a function that returns the storage, because reading `window.localStorage` can itself throw a SecurityError. It returns the saved value if it is exactly `ru` or `en`, and otherwise `ru`, including when getting or reading the storage throws. `saveLang(getStorage, lang)` ignores any throw the same way. `locale(lang)` is `ru-RU` or `en-US`. `money(lang)` returns a USD formatter: `80,00 $` (with a non-breaking space) or `$80.00`. `wholeMoney(lang)` is the same with no fraction digits, for quick amounts. `number(lang)` groups digits. `plural(lang, count, forms)` picks a form with `Intl.PluralRules`, where `forms` has `one`, `few`, `many` and `other` for Russian and `one` and `other` for English. `parseAmount(text)` accepts `.` or `,` as the decimal separator and otherwise keeps 001's rule. `oneDecimal(lang)` formats ratings. `ownValue(map, key)` reads only own keys, so a code such as `constructor` never reaches the prototype. |
| `frontend/shared/src/LangContext.tsx` (new) | `createLang(dictionaries)` builds one page's `LangProvider`, `useLang()` and `LangSwitcher`. Each page has its own factory call in `shop/src/lang.ts` and `operator/src/lang.ts`, so the two pages never share message types. Every dictionary extends `BaseMessages` (`title`, `langGroup`). `LangProvider` holds the language, initialised from `readLang(() => localStorage)`. A change saves the choice. A `useLayoutEffect` sets `document.documentElement.lang` and `document.title` on the first render and on every change, before paint. `useLang()` returns `{ lang, setLang, t }`. `LangSwitcher` renders a `role="group"` named `t.langGroup` ("Язык" or "Language") with two `type="button"` buttons. Each has `aria-pressed`, the visible text `RU` or `EN` and a `lang` attribute, and no `aria-label`. It keeps the global `:focus-visible` outline: its pressed and segmented styles never reset `outline` (002 AC-11 tabs from the page start, so RU and EN are now the first tab stops). On phones it is a compact segmented control, about 4.5rem wide, that wraps with `.header-end`. |
| `frontend/shared/src/i18n.test.ts` (new) | Unit tests for AC-3, the money and plural formats, and `parseAmount` (AC-6). |
| `shop/src/messages.ts` (new) | `interface Messages`, plus `en: Messages` and `ru: Messages`. Plain strings and functions for text with values, such as `signedInAs(role)` or `topUp(amount, status)`. The English values are exactly today's strings. Includes `codes`: a `Readonly<Record<string, string>>` of server code labels and an `errors` map of error sentences. English `codes` and `errors` are empty, so English keeps the 001 fallback `label()` and `sentence()` output exactly. |
| `shop/src/messages.test.ts` (new) | AC-4: both dictionaries have the same keys at every depth, no empty values, and Russian has every code in `SERVER_CODES`. |
| `shop/src/catalog.ts` | The existing English API stays as it is, so the 002 unit tests keep passing without edits (NFR-1). `Product.name`, `Product.spec` and `Product.category` stay English strings, and the English category name is the category's stable key. `FEATURED.pitch` stays the English string. New: `PRODUCT_TEXT_RU: Record<productId, { name, spec }>`, `CATEGORY_NAMES_RU: Record<category, string>`, `FEATURED_PITCH: Record<Lang, string>`, and the helpers `productName(p, lang)`, `productSpec(p, lang)` and `categoryName(c, lang)`. `filterProducts(list, query, category, lang = "en")` matches `productName(p, lang)`, and `category` stays the English key, so a selection survives a switch. A module-load check, like the seed check, fails if a product or category has no Russian text. The seed and featured mappings and the FNV hash do not change. |
| `shop/src/format.ts` | Existing exports keep their signatures and English output. Each gains an optional last parameter `lang = "en"`: `usd(cents, lang)`, `signed(cents, lang)` and `topUpMessage(topUp, lang)`. `label` and `sentence` are unchanged. New: `codeLabel(t, value, fallback)`, which returns `t.codes[value]` or else the call site's current output (see "Server codes"), and `errorSentence(t, code)`, which returns `t.errors[code] ?? sentence(code)`. `parseCents` delegates to the shared `parseAmount`. |
| `shop/src/main.tsx`, `App.tsx`, `Layout.tsx`, `Storefront.tsx`, `AccountView.tsx`, `RunsView.tsx`, `components.tsx` | Wrap in `LangProvider`, read `t` from `useLang()` and replace every literal. `LangSwitcher` goes in both header variants, before the session block. `Table` headings and `data-label` come from `t`. The shop CSS rules that used to match `td[data-label=Price]` and `td[data-label=Item]` now match `#orders td:nth-child(3)` and `td:nth-child(1)`, because the labels are translated. Reordering the order columns means updating those rules. `Status` uses `codeLabel`. |
| `operator/src/messages.ts` (new), `operator/src/main.tsx`, `operator/src/App.tsx` | The same pattern for Ledgerline. Option elements get explicit `value` attributes equal to today's text and show translated text. |
| `shop/index.html`, `operator/index.html` | `lang="ru"` and the Russian title as the static default, so the first paint before the script runs matches the default. |
| `frontend/tsconfig.json` | Include `shared/src`. |
| `browser/playwright.config.js` | Pin English (see below). |
| `browser/i18n.spec.js` (new) | Russian browser tests. |

### Feedback stays live across a switch

`shared/src/LangContext.tsx` exports the generic `Say<M>` and `useSay<M>()`, and the shop's `components.tsx` aliases them for its `Messages`. The hook's setter wraps the message as `setState(() => say)`, because React would otherwise call the function as a state updater. The operator's `App.tsx` uses the same hook.

Feedback state today holds a finished string. It changes to hold a message function, `type Say = (t: Messages) => string`, rendered with the current `t`. This covers every feedback state: `loginFeedback` and `refreshFeedback` in `App.tsx`, `topUpFeedback` and `orderFeedback` in `AccountView.tsx`, `feedback` in `RunsView.tsx` and `feedback` in the operator `App.tsx`. The `paying` map in `AccountView` stores a marker, `"pay"` or `"retry"`, instead of `button.textContent`, so a button whose request is in flight is worded in the current language. A switch then re-renders shown feedback in the new language (edge case), and a reply that arrives after a switch uses the language current at render. `UNKNOWN_OUTCOME` becomes a dictionary key. The intent and idempotency logic in `intents.ts` does not change.

### Server codes

`SERVER_CODES` in `shop/src/messages.ts` lists every code the shop page can display, each with its source:

- Statuses (`schema.sql` CHECK lists): `pending`, `confirmed`, `failed`, `unpaid`, `paid`, `running`, `interrupted`, `completed`, `completed_with_issues`. Attempt outcomes: `paid`, `insufficient_funds`, `already_paid`.
- Entry sources (`schema.sql`): `notification`, `reconciliation`, `order`.
- Discrepancy and notification reasons (`Outcome.java`, `Scan.java`): `applied`, `duplicate`, `registration_pending`, `invalid_reference`, `unknown_reference`, `owner_mismatch`, `currency_mismatch`, `amount_mismatch`, `invalid_status`, `payment_mismatch`, `terminal_conflict`, `invalid_record`.
- Run errors (`Scan.java`): `scan_timeout`, `operator_page_unavailable`, `invalid_cursor`.
- API errors (`Sessions`, `RequestGuard`, `RunController` and the order and top-up controllers): `invalid_input`, `invalid_credentials`, `identity_mismatch`, `forbidden`, `unauthenticated`, `invalid_origin`, `run_busy`, `run_not_found`, `order_not_found`, `key_conflict`, `storage_unavailable`, `insufficient_funds`, `already_paid`.

T-01 confirms this list against the source. `messages.test.ts` also extracts the CHECK values from `schema.sql` and the reason literals from `Outcome.java`, and fails on any that `SERVER_CODES` lacks, so the list cannot drift.

`OPERATOR_CODES` in `operator/src/messages.ts`. `operator/src/messages.test.ts` checks statuses and delivery against the operator's `schema.sql`, and delivery and modes against `DemoController.java`. The error codes are a hand-kept list, because the operator builds them in several places. An unknown one shows raw: errors `unauthorized`, `invalid_input`, `invalid_transition`, `not_found`, `storage_unavailable`; statuses `pending`, `confirmed`, `failed`; delivery `immediate`, `withheld`, `dropped`, `replay`; modes `auto`, `manual`.

**English fallback keeps each call site's current output.** English dictionaries carry no code labels. Each call site falls back to exactly what it shows today:

- `label(value)` for the `Status` pills, entry sources, notification-issue reasons, run status and run error;
- the raw code for `RunsView`'s `issue.reason` line, the operator status and delivery pills and the operator `describe()` fallback;
- `sentence(code)` for shop error feedback.

In Russian, an unknown code uses the same per-site fallback.

### Pinning English in the existing suites (NFR-1)

`playwright.config.js` sets `use.storageState` to an inline state with `localStorage` `ui-lang=en` for the origins `new URL(process.env.SHOP_URL || "http://localhost:8080").origin` and `new URL(process.env.OPERATOR_URL || "http://localhost:8081").origin`. Origins must match exactly, and run-compose uses `127.0.0.1`. Playwright 1.58.2's `runBeforeCreateBrowserContext` hook merges `use` options into every `browser.newPage()` and `browser.newContext()` made in a test, filling only the keys the call leaves out, and `context.newPage()` shares its context's storage. T-05 adds a probe test covering `browser.newPage()`, `browser.newPage({ viewport })` and `context.newPage()`. Any fallback must be config-only, for example a `globalSetup` that writes a state file. `flows.spec.js` and `storefront.spec.js` are not edited at all.

`i18n.spec.js` uses `test.use({ storageState: { cookies: [], origins: [] }, locale: "en-US" })`, so it starts with no saved choice and an English browser language. That proves AC-1's "whatever the browser language".

### Contracts that must hold

- Every 002 contract holds in English. In Russian, the uniqueness rules of 002 still hold for the Russian words. Only one button contains "Войти" or "Выйти", and only one contains "Пополнить". The switcher buttons are named only `RU` and `EN`. No switcher text or group label contains a word the 001 or 002 tests match, such as "Sign", "Mode", "Status", "Delivery", "Password", "Username" or "Amount".
- `#balance` holds exactly `usd(balanceCents, lang)`.
- `#identity` is "Signed in as {role}" in English and "Вы вошли как {role}" in Russian.
- Element IDs, row semantics and DOM identity of the Pay button across polling stay as they are. A language switch may re-render the button's text but must not remount it. The row key stays the order ID, and `Table` keys its `<th>` and `<td>` by column index instead of the heading text, because translated headings would otherwise change every cell key on a switch.
- The header with the switcher must fit 375 px in English too. Proof in English: 001's "FR-5 and FR-6 | a phone shows every table without sideways scrolling" (Pay `boundingBox`, `html, .table-wrap` overflow) and 002's `expectNoPageOverflow` tests. Proof in Russian: AC-10.
- `aria-pressed` on the switcher reflects the current language.

### Russian money and amounts

`Intl.NumberFormat("ru-RU", { style: "currency", currency: "USD" })` gives `80,00 $` with U+00A0 before the sign and U+00A0 as the thousands separator. Tests compare against the formatter output, not a typed literal. Catalog ratings use a per-language formatter with one fraction digit (`4,7` or `4.7`).

The operator's raw cents column and its KPI counts stay ungrouped in both languages. The cents column mirrors the server's integer value, and the counts are small. This is deliberate, not a gap in FR-7.

Quick-amount buttons read `25 $`, `50 $` and `100 $` in Russian (currency format with both `minimumFractionDigits` and `maximumFractionDigits` set to 0) and fill `25,00`. The amount label is "Сумма (USD)".

## Test strategy

New tests are titled with a `003` prefix.

| AC | Evidence |
|---|---|
| AC-3, AC-6 (parsing) | `shared/src/i18n.test.ts`: `readLang` with missing, `de`, `EN` and throwing storage gives `ru`. Money in both languages, plural forms for 1, 2, 5, 11, 21 and 22, and `parseAmount` for comma, dot and limit cases. |
| AC-4 | `shop/src/messages.test.ts` and `operator/src/messages.test.ts`: deep key equality except for `codes` and `errors`, non-empty values, and every code in `SERVER_CODES` / `OPERATOR_CODES` (plus those extracted from `schema.sql` and `Outcome.java`) having a Russian label. The type check enforces the `Messages` interface (NFR-3). |
| AC-7 (filter) | New cases in `catalog.test.ts`, with the existing cases untouched: Russian and English name matching, every product and category having Russian text, and the category key being independent of the language. |
| FR-7 plurals | `messages.test.ts` checks both languages for 1, 2, 5, 11, 21 and 22 in: the catalog count, with and without "in {category}"; "Showing X of Y runs"; the run counts "N scanned · N recovered · N already processed"; review counts and "out of 5"; and the operator "cents" screen-reader suffix. |
| AC-5 (paid and insufficient-funds wording) | `shop/src/messages.test.ts`, "003 AC-5 \| order paid…" and "…insufficient funds…". The browser test cannot pay a real order without disturbing seed data that `storefront.spec.js` reads, so in the browser it proves Russian payment feedback with the order-not-found reply. |
| AC-1, AC-2, AC-3, AC-5, AC-7, AC-8, AC-10, AC-11 | `browser/i18n.spec.js` against the Compose stack, in Russian. AC-2 runs signed out, where polling stops, and asserts that the switch sends no request. Signed in, it asserts that only polling requests (`/api/account`, `/api/reconciliations`) are seen. AC-5 records requests around the signed-in switch and allows only polling GETs. It also checks that a focused Pay button stays focused, as the same node, across a switch. AC-3 seeds `ui-lang=xx` through an init script. AC-5 and AC-8 make a top-up, a payment, a reconciliation and an operator change, so they reuse the 001 helpers' approach and run after `flows.spec.js` (alphabetical order with `workers: 1`). They make no assumption about a fresh shopper. `i18n.spec.js` runs between `flows.spec.js` and `storefront.spec.js` (alphabetical order), so its writes must not disturb the latter. It pays only orders that exist because of its own top-ups, never `other`'s seed order, which `storefront.spec.js` AC-5 reads. It resolves only payments from its own top-ups and restores the operator mode it changes. AC-10 repeats the 002 asset and 375 px checks with no saved choice. |
| AC-9 | `npm test`, `npm run build`, `mvn verify` and `npm run test:compose`, with `flows.spec.js` and `storefront.spec.js` unchanged. `git diff` must show no change to those files. |

## Known limitations

- AC-3 covers a throwing or invalid `localStorage`. When a browser blocks all site storage, `sessionStorage` throws as well, and 001's session and intent code (`App.tsx`, `intents.ts`) fails before the language can matter. Guarding it would change 001 and is out of scope.
- A language switch re-renders every live region (`role="status"` feedback and the catalog count), so screen readers announce shown feedback again in the new language. This is accepted: it confirms the switch.
- Other open tabs keep their language until they reload. FR-3 requires the choice to be saved, not synced live.
- Pasted amounts with grouping or a currency sign (`1 000,00`, `12,50 $`) are rejected with the limit message, as in 001. Nothing is ever mis-parsed.

## Trade-offs and rejected alternatives

- **i18next or react-intl.** Rejected: a new dependency and runtime for two small pages. `Intl` already does the formatting and plurals.
- **Browser-language detection.** Rejected: the user asked for Russian as the primary language for everyone.
- **Language in the URL (`?lang=`).** Rejected: tests and links use `/` and `/demo`, and a query parameter would leak into the server's static routing.
- **Rewriting the existing tests to Russian.** Rejected by the user, who chose to pin English.
- **Translating server error codes on the server.** Rejected: 001's contract and the non-goal of no server change.
- **Cookie for the choice.** Rejected: it would travel with every request. `localStorage` stays in the browser.

## Change log

- 2026-12-23 · Created.
- 2026-12-23 · First review: the catalog and format APIs stay backward compatible, Table keys cells by column index, the full code list with a drift test, the per-site English fallback, a config-only English pin, safe storage access, the switcher's focus and phone layout, and the `paying` map stores a marker.
- 2026-12-23 · Implementation review round 1: the module rows now describe `createLang` and the per-page `lang.ts`, `useSay` is added, and the ungrouped operator numbers are recorded as deliberate.
- 2026-12-23 · Implementation review round 2: `lang` and the title are set before paint, known limitations are recorded, and AC-5's paid and insufficient-funds wording is proven by `messages.test.ts`, because the browser test cannot pay a real order without disturbing the seed data.
- 2026-12-23 · Implementation review round 3: shared `useSay`, `ownValue` and `oneDecimal` helpers, an operator code drift test, and the CSS column selectors and pre-paint `lang` are documented.
- 2026-12-23 · Final review: the AC-5 split between unit and browser tests and the hand-kept operator error list are recorded, and `wholeMoney` is described.
