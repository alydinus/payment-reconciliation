# 002 · Implementation plan

**Approved** · 2026-12-23 · [Requirements](spec.md)

## Architecture

The change is frontend only, under `frontend/**`, plus a new browser test file. No Java, schema, seed or HTTP contract changes. The page logic of 001 (`App.tsx` session handling, `intents.ts`, `api.ts`, the pay and top-up flows in `AccountView.tsx`) stays as it is. Only markup structure, styling and the presentational components around it change.

### Shop modules

| File | Role |
|---|---|
| `shop/src/catalog.ts` (new) | Mock data. `PRODUCTS`, a readonly list of at least 10 products: `id`, `name`, `category`, `priceCents`, `rating`, `reviews`, `spec`, `art` (an illustration key) and `tint`. `CATEGORIES`, derived from it. `SEED_PRODUCTS`, which maps the three seed order IDs to fixed product IDs priced at $80.00. `productForOrder(orderId)` returns the seed product, or for any other ID `PRODUCTS[fnv1a(orderId) % PRODUCTS.length]`. `filterProducts(list, query, category)` matches the name case-insensitively after trimming and filters by category. Pure, with no DOM. |
| `shop/src/catalog.test.ts` (new) | Vitest for AC-4 and the filter half of AC-2. |
| `shop/src/art.tsx` (new) | `<ProductArt kind tint />`: inline SVG line illustrations (headphones, keyboard, speaker, watch, earbuds, mouse, webcam, charger, lamp, controller), `aria-hidden`, drawn with `currentColor` on a tinted tile. |
| `shop/src/Storefront.tsx` (new) | Header search state is lifted into `App`. Renders the category nav, a hero that features one product, and the catalog grid with the wishlist toggles and the empty state. Wishlist IDs are kept in `sessionStorage` under `shop-wishlist`. |
| `shop/src/App.tsx` | New layout shell. For visitors and shoppers: header (brand, search, `#wallet-chip`, `#identity`, `#sign-out`), storefront, then the account area or the sign-in panel. For admin: a back-office header (brand, "Back office", `#identity`, `#sign-out`) and only `#operator`. Session logic unchanged. |
| `shop/src/AccountView.tsx` | Two-column layout: orders on the left as product rows, wallet panel on the right with `#balance`, the Add funds form and quick amounts ($25, $50, $100), then the full-width top-ups, attempts and history. Flows and texts unchanged. |
| `shop/src/RunsView.tsx` | Back-office styling and a run summary layout. Texts tested by 001 unchanged. |
| `shop/src/components.tsx` | `Table` keeps its explicit roles and `data-label` cards on narrow screens. Adds an `empty` prop for custom empty states. |
| `shop/src/style.css` | Whole design system. |
| `shop/index.html` | Title "Northwire · Electronics". No new external links. |

### Operator page

`operator/src/App.tsx` gets a branded shell for Ledgerline Sandbox (top bar, sidebar-free single column, KPI strip of payment counts by status, records table with status pills), and `operator/src/style.css` a full restyle. Labels Username, Password, Mode, Status, Delivery, Shop reference, buttons Sign in, Set mode, Apply, Refresh payments, the per-row button whose name is the full shop reference, and `#feedback` all stay.

### Contracts with the 001 tests that must hold (NFR-1)

Playwright matches `getByLabel` and `getByRole({ name })` as case-insensitive substrings, and `getByLabel` also matches `aria-label`. Every rule below accounts for that.

**Shop: identity and session**
- `#identity` text is exactly "Signed in as {role}", or empty when signed out. Styling may change, the text may not.
- Only one button on the page may contain "Sign in" (the sign-in form submit), "Sign out" (`#sign-out`) or "Add funds" (the top-up submit). The header wallet chip is not a button and no teaser offers a sign-in button.
- Labels: only the original controls may have a label or `aria-label` containing "Username", "Password" or "Amount". The search field is labelled "Search products". Quick-amount buttons are named "$25", "$50" and "$100", are `type="button"` and have no `aria-label`.

**Shop: balance and account**
- `#balance` exists once, inside `#account`, and holds exactly `usd(balanceCents)`, or nothing before the account loads and after sign-out. The header chip `#wallet-chip` is a separate element outside `#account`.
- `#account` contains all shopper account content, including the wallet panel, and is hidden when signed out or for admin.
- The account tables stay visible with no tabs or collapsing, because `getByRole("row")` ignores hidden rows.

**Shop: order rows (`#orders`)**
- There is one `role=row` per order, plus the header row. There is no subtotal or summary row.
- Each row contains exactly one button, Pay or Retry. There is no wishlist toggle, link or other button.
- The row shows only the order's real price. The product name and art live in an extra cell. The Pay button's name stays exactly `Pay $X` or `Retry payment request`, as plain text with no `aria-label`.
- Row keys stay the order ID. The Pay button stays the same DOM node across polling refreshes, because the focus test depends on it.

**Shop: tables**
- Status, source and reason cells keep `label(value)` text verbatim: "confirmed", "pending", "failed", "insufficient funds", "notification", "reconciliation" and "terminal conflict". Pills add styling only.
- `#entries` Change cells hold exactly the signed amount, for example "-$80.00". Product names go in the reference cell, through an AccountView-only row builder. The shared `entryRow` used by RunsView stays unchanged.
- `Reference` markup stays: one `.id` per reference with `title` set to the full ID, the full ID in its text, and the `.id-middle` ellipsis. A top-up reference renders under 150 px wide.

**Shop: feedback texts stay verbatim**
- "Enter an amount from $0.01 to $10,000.00 with up to two decimal places."
- `UNKNOWN_OUTCOME`
- "Order paid."
- "Top-up of $X is pending/confirmed/failed."
- "Insufficient funds. Add $X to pay for this order."
- "Your session changed. Sign in to continue."
- "Sign-in failed."
- "Could not refresh. Retrying shortly."

**Shop: admin view**
- The page renders no storefront, catalog or product art. Runs are the only `<article>` elements on the page, and no recovered payment ID appears outside its run's article.
- Each run's `h3` is "{status} · {id}", and the "N scanned · N recovered · N already processed" text stays.
- The rest stays: `#reconcile` named "Start reconciliation", `#run-feedback`, `#runs-note` and `#notification-issues`.
- Catalog cards use `<li>` in a list, never `<article>`.

**Operator**
- Username keeps `defaultValue="admin"`.
- Labels Username, Password, Mode, Shop reference, Status and Delivery are unique. No other label or `aria-label` contains "Mode", "Status", "Delivery" or "Password", including KPI tiles and pills.
- Mode and Status stay `<select>`s with the same option values. Status is disabled on replay.
- Buttons: Sign in, Set mode, Apply and Refresh payments are the only buttons whose names contain those words. Each row has exactly one button, whose name is the full shop reference. No other button contains a shop reference.
- The records table lists every payment, with no filtering, pagination or collapsing. KPI tiles are display only.
- `#feedback` texts stay: "Payment updated.", "Mode set to …" and the `messages` map.

**Layout and assets**
- `html` and every `.table-wrap` fit 375 px. Category pills wrap.
- No `overflow-x: hidden` on html or body to mask overflow. A sticky header may not cover click targets, so the header is not sticky.
- Neither `index.html` gets a new `src` or `href` starting with "/". A favicon, if any, is a data URI.
- No dynamic imports, no `React.lazy`, and no image or SVG file imports. All art is JSX.

## Design tokens

Concept: a store whose visual signature is product line art on tinted tiles, like a spec sheet printed on coloured stock. Everything around the art stays quiet: a cool neutral base, one strong brand colour and tabular figures for money.

| Token | Value | Use |
|---|---|---|
| `--ink` | `#16202C` | Text, header background |
| `--paper` | `#F3F5F7` | Page background |
| `--surface` | `#FFFFFF` | Panels |
| `--brand` | `#0B5D57` (deep circuit teal) | Primary buttons, links, focus ring |
| `--signal` | `#FFB81C` (LED amber) | Background only, always with `--ink` text: price tags, wishlist active, header wallet chip |
| `--line` | `#D6DCE3` | Borders |
| Tints | `#DCEBEA`, `#E6E2F3`, `#F6E7D6`, `#DDE7F5`, `#EEDFE4` | Art tiles, one per product |
| Status | Existing 001 pairs (green, red, amber), kept at AA contrast |

Type: the system UI stack only, because NFR-2 forbids web fonts. Display headings use `ui-rounded, "SF Pro Rounded", "Segoe UI Variable Display", system-ui` at weight 750 with tight tracking. Body text is 16 px/1.5. All money uses `font-variant-numeric: tabular-nums`. Scale: 0.8125 / 0.875 / 1 / 1.25 / 1.6 / 2.4 rem.

Layout (desktop):

```
┌ header (ink): Northwire ▸ [ Search products ] ......... [ $100.00 store credit ] shopper · Sign out
├ category pills: All · Audio · Keyboards · Smart home · Wearables · Accessories
├ hero: featured product art (large tile) | name, one-line pitch, price, rating
├ "Shop the range" grid: 4 columns → 2 → 1, art tile, name, spec, rating, price, wishlist
├ account (signed in)
│   ┌ Your orders (product rows, Pay) ───────────┐ ┌ Store credit ───────────┐
│   │                                             │ │ #balance  [25][50][100] │
│   └─────────────────────────────────────────────┘ │ Amount (USD) [Add funds]│
│                                                   └──────────────────────────┘
│   Top-ups · Payment attempts · Balance history (full-width tables)
└ footer: store links (plain text), demo notice
```

Signed out, the account area is replaced by a sign-in panel beside a static note that orders and store credit appear after sign-in. Content is left aligned. One orchestrated motion: the hero art fades in once on load, disabled under `prefers-reduced-motion`. No hover animation on cards beyond a border-colour change.

The operator page (Ledgerline) uses its own palette, deep indigo `#2B2A6B` with a white surface and a violet accent `#6D5BD0`, so it never reads as the same company.

## Test strategy

New tests are titled with a `002` prefix, such as "002 AC-4", so they never collide with 001's IDs.

| AC | Evidence |
|---|---|
| AC-4 | `catalog.test.ts`: seed IDs give their fixed products, and 200 random UUIDs are stable over two calls and always in range. |
| AC-2 | `catalog.test.ts` for the filter function, plus `browser/storefront.spec.js` for the empty state and its clear control. |
| AC-1, AC-3, AC-6, AC-8, AC-10, AC-11 | New `browser/storefront.spec.js`, read only. It makes no top-up, payment, reconciliation or mode change, and tolerates any account state, because it shares the Compose database with `flows.spec.js`, whose first test needs a fresh shopper. With `workers: 1`, files run in alphabetical order, so `flows` runs first. The new file must keep that and never mutate state. AC-3 runs signed out, where no polling happens. AC-8 records requests for both pages. AC-11 checks the focus outline style on a tabbed control, `aria-hidden` on every `svg`, and computed `animation-name: none` under emulated reduced motion. |
| AC-5 | `storefront.spec.js`, signed in as `other`: its seed order row shows the mapped product name and an art `svg`. The header chip equals `#balance`. |
| AC-7 | Run `npm test`, `npm run build`, `mvn verify` (with PostgreSQL) and `npm run test:compose` unchanged. |
| AC-9 | 001's phone test already covers overflow for shopper and admin. `storefront.spec.js` adds a signed-out 375 px check of `html`. |

## Trade-offs

- A real cart was rejected: it would need order creation, which 001 excludes, and a fake cart would mislead the reviewer.
- Mock data in the frontend rather than a products table: no schema or seed change, so the 001 invariants and tests stay intact.
- No component or CSS library, as 001 decided: a few hand-written components keep the bundle at one script and one stylesheet.

## Change log

- 2026-12-23 · Created.
- 2026-12-23 · As built: on screens 60rem and narrower the wallet panel sits above the orders, and below 36rem the catalog has two columns. The operator page renders "Refresh payments" only once signed in; before, it sat in the hidden controls, so nothing visible changes. The admin footer omits the catalog notice.
- 2026-12-23 · First review: listed every 001 test contract, including substring name matching, order-row buttons, verbatim texts and admin articles. The admin view has no storefront, `storefront.spec.js` is read only, and the signal colour is used only as a background.
