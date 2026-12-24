# 002 · Storefront UI

**Approved** · 2026-12-23 · [Requirements of the service](../001-payment-reconciliation/spec.md) · [Assignment](../../docs/TASK.md)

## Problem and scope

The assignment describes an online shop whose shoppers top up a wallet and pay for orders. Today the shop page looks like an internal wallet dashboard: tables of IDs with no products, no store identity and no browsing. A reviewer cannot recognise it as a shop. The mock payment operator page is unstyled, so it does not read as a separate payment provider either.

Redesign both pages so the shop looks and feels like a real electronics store and the operator page looks like a payment provider's sandbox dashboard. Use mock product data, which lives only in the browser, so the orders, top-ups and wallet look like a real purchase.

**Goals.** A recognisable storefront with a catalog, product imagery and a checkout-style order list. A wallet that reads like store credit. The admin reconciliation view and the operator page both look like back-office tools.

**Non-goals.** Spec 001 does not change: no FR, NFR or AC of 001 changes, and neither does any server endpoint, schema, seed, request, idempotency rule or polling behaviour. No real cart, order creation, product search API, product persistence or checkout of catalog items. Order creation stays out of scope as 001 says.

## User stories

- As a shopper, I land on a store with a name, categories and products, and I can browse and filter the catalog.
- As a shopper, my unpaid orders appear as products with a picture, a name and a price, and I pay for them from my store credit.
- As a shopper, I add store credit from a wallet panel and follow my top-ups, payment attempts and balance history in my account area.
- As the store admin, I see reconciliation runs and rejected notifications in a back-office layout.
- As the operator, I control mock payments on a page that looks like a payment provider's sandbox.

## Functional requirements

| ID | Required behaviour |
|---|---|
| FR-1 | For visitors and shoppers, the shop page shows a store header with the store name, a search field, category navigation, a wallet summary that shows the available balance once a shopper signs in, and the signed-in identity with sign-out. |
| FR-2 | The shop page shows a mock catalog of at least 8 electronics products across at least 4 categories. Each has a name, category, price, rating with review count, a short spec line and an inline illustration. Search by name, and category selection, filter the catalog in the browser. An empty result says so and offers to clear the filters. |
| FR-3 | Catalog items cannot be bought, because 001 excludes order creation. Each offers a wishlist toggle kept for the browser session and states that it is a showcase item. No control pretends to place an order. |
| FR-4 | Every order from the server is shown as a product: illustration, product name and the order's real price and status, with its reference kept. Order rows never show a catalog list price. The same order ID always maps to the same product. A known seed ID maps to a fixed product. An unknown ID maps to a product chosen deterministically from the ID. |
| FR-5 | The wallet panel holds the balance, the Add funds form and quick amount buttons that fill the amount field without submitting it. |
| FR-6 | The account area keeps all of 001's information visible at once: top-ups, orders, payment attempts and balance history. Attempts and history name the product next to order references. Status, source and amount texts stay exactly as 001 shows them. |
| FR-7 | Signed out, the page shows the storefront and catalog, and the header shows a sign-in link. There is no sign-in form or note on the storefront. Sign-in itself is on its own page, specified by spec 005. |
| FR-8 | Signed in as admin, the shop page shows a back-office header (store name, identity, sign-out, no search and no wallet summary) and only the reconciliation runs, their recovered credits and rejected notifications. Neither the storefront nor product data is shown. |
| FR-9 | The operator page is restyled as a payment provider sandbox with its own brand, distinct from the shop. It keeps the same controls and the same records. |

## Non-functional requirements

| ID | Constraint |
|---|---|
| NFR-1 | Every browser test, unit test and page test of 001 passes unchanged. Element IDs, accessible labels, button names, feedback texts and table row semantics stay as those tests require. |
| NFR-2 | Each built page loads exactly one script and one stylesheet from its own service. No external fonts, images or other network resources, so the demo works offline and the page test of 001 still holds. Illustrations are inline SVG. |
| NFR-3 | Responsive from 375 px wide: no horizontal page or table overflow, and Pay buttons stay on screen. |
| NFR-4 | Accessible: keyboard focus is visible, text and status contrast meets WCAG AA (4.5:1 for body text), illustrations are decorative and hidden from screen readers, and motion respects reduced-motion preferences. |
| NFR-5 | Mock data is clearly separated in its own module and never sent to the server. |

## Acceptance criteria

| ID | Given | When | Then | Covers |
|---|---|---|---|---|
| AC-1 | A signed-out visitor | They open the shop | The store header, category navigation, catalog of at least 8 products and the header's sign-in link are visible. There is no sign-in form or note, and no account data is shown. | FR-1, FR-2, FR-7 |
| AC-2 | The catalog | The visitor types a product name fragment, then chooses a category, then a term that matches nothing | Only matching products remain each time. The last shows an empty-state message with a control that clears the filters. | FR-2 |
| AC-3 | The catalog, signed out | The visitor toggles a product's wishlist control | Its pressed state flips and survives a reload in the same tab. The toggle triggers no request. | FR-3, NFR-5 |
| AC-4 | Order IDs | The mapping function runs on the seed IDs and on arbitrary IDs, twice each | Seed IDs map to their fixed products. Every ID maps to the same catalog product each time. | FR-4 |
| AC-5 | The shopper signed in | The account loads | Each order row shows a product name and illustration plus the order's real price, status and full ID in its text (displayed shortened). The balance shows in the header and in the wallet panel. | FR-1, FR-4, FR-6 |
| AC-6 | The wallet panel | The shopper presses a quick amount | The amount field holds that value and no top-up starts until Add funds is pressed. | FR-5 |
| AC-7 | The full suites of 001 | They run against the redesigned pages | All pass unchanged. | NFR-1 |
| AC-8 | Both built pages, shop and operator | Their HTML and network requests are inspected | Each loads one script and one stylesheet from its own origin and nothing else. | NFR-2 |
| AC-9 | A 375 px wide viewport, shopper and admin | The pages render | No overflow on the page or tables. Pay buttons are inside the viewport. | NFR-3 |
| AC-10 | Admin signed in to the shop, and the operator page | The pages render | The admin page shows no catalog, search, wallet summary or product art. The operator page shows the Ledgerline brand and status counts that match its records. | FR-8, FR-9 |
| AC-11 | Either page | A keyboard user tabs through it, and reduced motion is set | Every focused control shows a visible focus ring. All illustrations are hidden from assistive technology. No animation runs. | NFR-4 |

## Edge cases

- A shopper with no orders sees an empty order state that points them to the catalog.
- An order whose status is neither unpaid nor paid still renders with its status label.
- The balance in the header is empty before the account loads and after sign-out, as 001's tests expect for `#balance`.
- The `#balance` element exists once and holds only the formatted amount. The header summary is a separate element and is not a button.
- Admin never sees the storefront, so the wishlist and catalog never render for admin.

## Assumptions

- The store is a fictional electronics retailer named Northwire, and the payment provider is a fictional sandbox named Ledgerline. Neither imitates a real company.
- Mock product data lives only in the frontend because 001 excludes order creation and its seed must stay as it is.
- Store credit is the shopper-facing name for the 001 wallet balance. Technical terms such as reference IDs stay visible, because the demo audience needs them for tracing.
- The user chose on 2026-12-23 to restyle both the shop and the operator page with an electronics theme.

## Change log

- 2026-12-23 · Created.
- 2026-12-23 · First review: the admin view drops the storefront, order rows never show catalog prices, 001 texts stay verbatim, and AC-10 and AC-11 were added.
- 2026-12-24 · FR-7 and AC-12: the header gets a sign-in link to the panel, because the panel sits below the whole catalog and visitors could not find it.
- 2026-12-24 · Superseded in part by spec 005: the sign-in form moved to its own page at `/sign-in`. FR-7 and AC-1 now describe the note and links (the note was later removed, see below), and AC-12 (the header link that scrolled to the form) is removed. Spec 005 AC-1, AC-2, AC-8 and AC-12 replace it.
- 2026-12-24 · Spec 005: the storefront's sign-in note was removed at the owner's request. FR-7 and AC-1 changed.
