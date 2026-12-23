# 003 · Localization: Russian as the primary language

**Approved** · 2026-12-23 · [Storefront UI](../002-storefront-ui/spec.md) · [Service requirements](../001-payment-reconciliation/spec.md)

## Problem and scope

Both pages, the Northwire shop and the Ledgerline operator sandbox, show hardcoded English text. The demo audience is Russian-speaking, so Russian becomes the primary language. English stays available.

**Goals.** Every piece of text a person sees on both pages is available in Russian and English. Russian is the default. A visitor can switch languages, and the page remembers the choice. Money, numbers and plural forms follow the rules of the chosen language.

**Non-goals.** No server change: no endpoint, schema, seed, error code, status value, cookie or header changes. The server never learns the language, and its JSON stays English codes. No third language, no right-to-left support, no translated URLs and no locale in the path. The currency stays USD, and the amount rules of 001 (from $0.01 to $10,000.00, at most two decimal places) stay as they are. Timestamps keep their UTC ISO format in both languages. Product names keep their fictional brand part ("Arc Studio"). Only the product type is translated.

## User stories

- As a Russian-speaking shopper, I open the shop and everything is in Russian: catalog, account, wallet, feedback and statuses.
- As a shopper, I switch to English and back, and the page stays in my choice after a reload.
- As the store admin, I see the back office and reconciliation runs in the chosen language.
- As the operator, I use the Ledgerline sandbox in Russian or English.
- As a Russian user, I can type an amount with a decimal comma, such as `25,50`.

## Functional requirements

| ID | Required behaviour |
|---|---|
| FR-1 | Both pages support exactly two languages, Russian (`ru`) and English (`en`). Russian is shown when no choice was saved, whatever the browser language. |
| FR-2 | Each page shows a language switcher with two options, RU and EN, in its header, for signed-out visitors, shoppers, admin and operator alike. The current language is marked as selected. Switching takes effect at once, without a reload, a sign-out or a server request. It keeps the session, form input, filters, wishlist and feedback state. |
| FR-3 | The choice is saved in the browser per page origin and survives a reload and a new tab. A missing, unknown or unreadable saved value means Russian. |
| FR-4 | All visible and assistive text is translated: headings, labels, placeholders, buttons, table headings and narrow-screen card labels, empty states, notes, footer, `aria-label` values, screen-reader-only text, the document title and the `<html lang>` attribute. |
| FR-5 | Every feedback message of 001 and 002 has a translation in both languages: sign-in, session change, refresh, top-up and payment results, the unknown-outcome message, reconciliation start and the operator's messages. |
| FR-6 | Server codes are shown translated: payment, top-up, order and run statuses, entry sources, rejection and run error reasons, and the error codes the pages show. A code with no translation falls back to exactly what that spot shows today: the label with underscores turned into spaces, or the raw code where the page shows it raw. |
| FR-7 | Money is formatted for the language: `80,00 $` in Russian and `$80.00` in English, still in USD. Review counts and other numbers use the language's grouping. Counts use correct plural forms, for example "1 товар, 2 товара, 5 товаров". This covers the catalog count (also with a category), "Showing X of Y runs", the run counts "N scanned · N recovered · N already processed", review counts and the rating text "out of 5", and the operator's "cents" screen-reader suffix. |
| FR-8 | The catalog's category names, product types, spec lines, featured pitch and rating text are translated. Search matches the product name as displayed in the current language. A selected category stays selected after a language switch. |
| FR-9 | The top-up amount field accepts either a dot or a comma as the decimal separator, in both languages. Quick amounts fill the field in the current language's style (`25,00` or `25.00`). The validation message states the limits in the current language and money format. |
| FR-10 | On the operator page, the Mode, Status and Delivery options show translated text but submit the same values as today. |

## Non-functional requirements

| ID | Constraint |
|---|---|
| NFR-1 | With English selected, every 001 and 002 browser and Java test passes with its assertions unchanged. The only allowed change is test setup that selects English before a page loads. Unit tests of 002 may change only to pass a language to a new function signature. Their expected English results stay the same. |
| NFR-2 | No new runtime dependency or network request. Each built page still loads exactly one script and one stylesheet, and translations are bundled with them. |
| NFR-3 | No missing translation can ship: the type check fails when a key exists in one language and not the other. |
| NFR-4 | The 375 px layouts of 002 hold in Russian, which is longer: no horizontal page or table overflow, and Pay buttons stay on screen. |
| NFR-5 | The switcher is keyboard operable, has a visible focus ring, exposes its pressed state and has an accessible group name. The 002 accessibility rules keep holding in both languages. |

## Acceptance criteria

| ID | Given | When | Then | Covers |
|---|---|---|---|---|
| AC-1 | A browser with no saved choice and an English browser language | A visitor opens the shop, then the operator page | Both are in Russian: `<html lang="ru">`, a Russian title, Russian headings and buttons, and RU marked selected. | FR-1, FR-2, FR-4 |
| AC-2 | The shop in Russian | The visitor presses EN, then reloads, then opens a new tab, then presses RU | The text changes to English at once, and the switch itself sends no request (signed out, where nothing polls). It stays English after the reload and in the new tab. RU brings Russian back. | FR-2, FR-3 |
| AC-3 | A saved value that is not `ru` or `en`, or a `localStorage` that throws | The page loads | It shows Russian and stays usable. | FR-3 |
| AC-4 | Each language's dictionaries for both pages | The type check and unit tests run | Both languages have the same keys, apart from the server-code maps, which English leaves empty on purpose. No value is empty, and every server code listed in the plan has a Russian translation. | FR-5, FR-6, NFR-3 |
| AC-5 | A shopper signed in, in Russian | The account loads and they press a quick amount, then add funds, then pay an order | Statuses, table headings, quick-amount names, the balance (`… $`), the top-up and payment feedback are in Russian. After a switch to English, each table has the same row count and the same IDs, and `#balance` shows the same cents. A focused Pay button stays focused, as the same element, across the switch. | FR-4 to FR-7, FR-9 |
| AC-6 | The amount field | The shopper enters `25,50`, `25.50`, `0,001` or `10000,01` | The first two start a top-up of 2,550 cents. The others are rejected with the localized limit message. | FR-9 |
| AC-7 | The catalog in Russian | The visitor searches a Russian product type, picks a category, then switches to English | The Russian term matches the products. The category stays selected and shows its English name after the switch. Counts use the right plural form. | FR-7, FR-8 |
| AC-8 | Admin signed in, and the operator signed in, in Russian | They start a reconciliation, change the mode and resolve a payment | Run status, counts, feedback, KPI titles, options and pills are in Russian, and the server receives the same values as in English. | FR-4 to FR-6, FR-10 |
| AC-9 | The full 001 and 002 suites with English selected | They run | All pass with unchanged assertions. | NFR-1 |
| AC-10 | Both built pages, in Russian | Their HTML and network requests are inspected, and they render at 375 px as visitor, shopper, admin and operator | One script and one stylesheet per page and nothing else. No horizontal overflow. | NFR-2, NFR-4 |
| AC-11 | Either page | A keyboard user tabs to the switcher and presses Enter or Space | Focus is visible, the pressed state changes and the language switches. | NFR-5 |

## Edge cases

- Switching language while a request is in flight: the reply's feedback is shown in the language current when it arrives.
- Feedback that was already shown when the user switches is shown again in the new language, not left in the old one.
- A product name typed in English while Russian is active matches nothing unless that name is also the displayed one. Brand parts such as "Arc" match in both.
- Unknown order statuses and unknown server error codes still render, using the 001 fallback text.
- The operator's `#feedback` for "Mode set to …" names the mode in the current language.
- Both pages run on different origins, so each keeps its own saved choice.

## Assumptions

- The user chose on 2026-12-23: Russian default with an EN switcher, both pages, Russian money format `80,00 $`, and existing tests pinned to English.
- "Primary" means default for everyone, not chosen from the browser language.
- The saved choice lives in `localStorage`, so it is shared across tabs of one origin. It is a display preference, not personal data.
- The amount field does not accept digit grouping ("1 000", "1,000.00"), as in 001. A comma is always the decimal separator, so "1,50" means 1.50 in English too.
- Russian translations are written by us and reviewed in the code review rounds. No professional translation pass.

## Open questions

- None blocking.

## Change log

- 2026-12-23 · Created.
- 2026-12-23 · First review: the per-site code fallback, an AC-2 limited to signed out, plural cases named, AC-4 exempts the code maps, AC-5 compares named fields, and digit grouping is an assumption.
- 2026-12-23 · Implementation review round 2: AC-3 is narrowed to a throwing `localStorage`. Fully blocked site storage also breaks 001's `sessionStorage` session code, which this spec does not change.
- 2026-12-23 · Final review: AC-5's paid and insufficient-funds wording is proven by unit tests (see plan, Test strategy). The browser proves Russian payment feedback with the order-not-found reply.
