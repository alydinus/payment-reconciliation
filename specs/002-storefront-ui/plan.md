# 002 · Implementation plan

**Approved** · 2026-12-23 · [Requirements](spec.md)

## Architecture

The change is frontend only, under `frontend/**`, plus a new browser test file. No Java, schema, seed or HTTP contract changes. The page logic of 001 (`App.tsx` session handling, apart from clearing the catalog filters on sign-out, `intents.ts`, `api.ts`, the pay and top-up flows in `AccountView.tsx`) stays as it is. Only markup structure, styling and the presentational components around it change.

### Shop modules

| File | Role |
|---|---|
| `shop/src/catalog.ts` (new) | Mock data. `PRODUCTS`, a readonly list of at least 10 products: `id`, `name`, `category`, `priceCents`, `rating`, `reviews`, `spec`, `art` (an illustration key) and `tint`. `CATEGORIES`, derived from it. `SEED_PRODUCTS`, which maps the three seed order IDs to fixed product IDs priced at $80.00. `productForOrder(orderId)` returns the seed product, or for any other ID `PRODUCTS[fnv1a(orderId) % PRODUCTS.length]`. `filterProducts(list, query, category)` matches the name case-insensitively after trimming and filters by category. `FEATURED` names the hero product and its pitch. Seed and featured mappings are checked when the module loads. Lookups use `Object.hasOwn`, so no ID can hit a prototype key. Pure, with no DOM. |
| `shop/src/catalog.test.ts` (new) | Vitest for AC-4, including prototype-key IDs, the filter half of AC-2 and the featured product. |
| `shop/src/art.tsx` (new) | `<ProductArt kind tint />`: inline SVG line illustrations (headphones, keyboard, speaker, watch, earbuds, mouse, webcam, charger, lamp, controller), `aria-hidden`, drawn with `currentColor` on a tinted tile. |
| `shop/src/Storefront.tsx` (new) | The search query and category live in `App` and are cleared on sign-out. Storefront renders the category nav, a hero that features one product, and the catalog grid with the wishlist toggles and the empty state. Wishlist IDs are kept in `sessionStorage` under `shop-wishlist`, deliberately for the whole tab, and a failed write keeps the toggle working in memory. Clear filters calls `App.clearFilters`, which owns the search ref and moves focus to the search field. |
| `shop/src/Layout.tsx` (new) | Presentational `SiteHeader` (storefront or back-office variant), `SignInPanel`, `SiteFooter` and `BrandMark`. `#wallet-chip` renders only once a shopper's account has loaded. |
| `shop/src/App.tsx` | Session, polling and page state, plus composition. For visitors and shoppers: header (brand, search, `#wallet-chip`, a "Your orders" link to `#account` for shoppers, `#identity`, `#sign-out`), storefront, then the account area (signed in only, since spec 005). For admin: a back-office header (brand, "Back office", `#identity`, `#sign-out`) and only `#operator`. Session logic is unchanged except that sign-out clears the catalog filters. |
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
| `--line-strong`, `--line-field`, `--line-on-dark` | `#9AA7B5`, `#77859A`, `#5B6878` | Hover and empty-state borders, input borders, borders on the dark header |
| `--brand-wash` | `#E4EFEE` | Hover background of secondary buttons |
| `--danger` | `#8C2B1E` | Error and failed-status text |
| `--ink-soft`, `--brand-deep` | `#4A5867`, `#08443F` | Secondary text, pressed brand buttons |
| `--focus` | `--brand`, white inside the teal wallet | Focus ring colour |
| Tints | `#DCEBEA`, `#E6E2F3`, `#F6E7D6`, `#DDE7F5`, `#EEDFE4` | Art tiles, one per product |
| Status | Existing 001 pairs (green, red, amber), kept at AA contrast |

Type: the system UI stack only, because NFR-2 forbids web fonts. Display headings use `ui-rounded, "SF Pro Rounded", "Segoe UI Variable Display", system-ui` at weight 750 with tight tracking. Body text is 16 px/1.5. All money uses `font-variant-numeric: tabular-nums`. Scale: 0.8125 / 0.875 / 1 / 1.25 / 1.6 / 2.4 rem.

Layout (desktop):

```
┌ header (ink): Northwire ▸ [ Search products ] ......... [ $100.00 store credit ] shopper · Sign out
├ category pills: All · Audio · Keyboards · Smart home · Wearables · Accessories
├ hero: featured product art (large tile) | name, one-line pitch, price, rating
├ "Shop the range" grid: auto-fill columns at least 14rem wide, two columns below 36rem, art tile, name, spec, rating, price, wishlist
├ account (signed in)
│   ┌ Your orders (product rows, Pay) ───────────┐ ┌ Store credit ───────────┐
│   │                                             │ │ #balance  [25][50][100] │
│   └─────────────────────────────────────────────┘ │ Amount (USD) [Add funds]│
│                                                   └──────────────────────────┘
│   Top-ups · Payment attempts · Balance history (full-width tables)
└ footer: store links (plain text), demo notice
```

(Superseded by spec 005: signed out, the storefront shows no account area, panel or note, only the header link to `/sign-in`.) Signed out, the account area is replaced by a sign-in panel beside a static note that orders and store credit appear after sign-in. Content is left aligned. One orchestrated motion: the hero art fades in once on load, disabled under `prefers-reduced-motion`. No hover animation on cards beyond a border-colour change.

The operator page (Ledgerline) uses its own palette, deep indigo `#2B2A6B` with a white surface and a violet accent `#6D5BD0`, so it never reads as the same company.

## Test strategy

New tests are titled with a `002` prefix, such as "002 AC-4", so they never collide with 001's IDs.

| AC | Evidence |
|---|---|
| AC-4 | `catalog.test.ts`: seed IDs give their fixed products, 200 random UUIDs are stable over two calls and always in range, and prototype keys such as `constructor` map to a product. |
| AC-2 | `catalog.test.ts` for the filter function, plus `browser/storefront.spec.js` for the empty state, its clear control and focus returning to the search field. |
| AC-1, AC-3, AC-6, AC-8, AC-10, AC-11 | New `browser/storefront.spec.js`, read only. It makes no top-up, payment, reconciliation or mode change, and tolerates any account state, because it shares the Compose database with `flows.spec.js`, whose first test needs a fresh shopper. With `workers: 1`, files run in alphabetical order, so `flows` runs first. AC-3 runs signed out, where no polling happens. AC-8 records requests for both pages, signed out and signed in. AC-11 focuses the pills, a wishlist toggle, a quick amount, Add funds and a Pay button and checks their outline, checks `aria-hidden` on every `svg`, and checks under reduced motion that the hero has no animation and operator buttons have no transition. |
| AC-5 | `storefront.spec.js`, signed in as `other`: its seed order row shows the mapped product name and an art `svg`, the order's own price from `/api/account` and no catalog price tag. The header chip equals `#balance`. |
| AC-7 | Run `npm test`, `npm run build`, `mvn verify` (with PostgreSQL) and `npm run test:compose` unchanged. |
| AC-9 | 001's "FR-5 and FR-6 \| a phone shows every table without sideways scrolling" proves that the tables fit and the Pay button stays inside the viewport for shopper and admin. `storefront.spec.js` checks at 375 px that neither `html` nor any element outside an internally scrolling table passes the viewport edge: signed out, as a shopper, as admin and on the operator page. 001's phone test also still runs. |
| Edge cases | States the shared database cannot produce safely (no orders, an unknown order status, a $1,234,567.89 balance, an unpaid order for the Pay focus check) come from `routeAccount`: the browser passes the real `GET /api/account` through, edits the JSON and changes nothing on the server. FR-1's filter reset on sign-out has its own test. |

## Trade-offs

- A real cart was rejected: it would need order creation, which 001 excludes, and a fake cart would mislead the reviewer.
- Mock data in the frontend rather than a products table: no schema or seed change, so the 001 invariants and tests stay intact.
- No component or CSS library, as 001 decided: a few hand-written components keep the bundle at one script and one stylesheet.

## Change log

- 2026-12-23 · Created.
- 2026-12-23 · First review: listed every 001 test contract, including substring name matching, order-row buttons, verbatim texts and admin articles. The admin view has no storefront, `storefront.spec.js` is read only, and the signal colour is used only as a background.
- 2026-12-23 · As built: on screens 60rem and narrower the wallet panel sits above the orders, and below 36rem the catalog has two columns. The operator page renders "Refresh payments" only once signed in; before, it sat in the hidden controls, so nothing visible changes. The admin footer omits the catalog notice.
- 2026-12-23 · Review rounds 1–3 of the code: a catalog lookup could crash the page on prototype keys, the wishlist write was unguarded, filters now clear on sign-out, large balances fit the wallet, the layout moved into `Layout.tsx`, colour tokens were added, and the edge-case tests use routed account data.
- 2026-12-24 · Header sign-in link (FR-7, AC-12): signed out, the storefront header shows `#header-sign-in`, an `<a href="#sign-in">` labelled like the panel's submit ("Sign in" / "Войти"). The panel section gets `id="sign-in"`. A click scrolls to the panel and focuses the username field through the existing ref. It prevents the default jump: in Chromium, focusing the field and then letting the fragment navigation run left the field unfocused. `href` stays for opening in a new tab. It is a link, not a button, so "Sign in" stays the only button with that name. It is hidden for shoppers and admin, like the panel.
- 2026-12-24 · On phones, card labels and times may wrap (AC-9). With the wider fonts of Linux, the label "ID платежа оператора" beside an ID made the cards of a run wider than the screen.
- 2026-12-24 · Superseded in part by spec 005. The signed-out sign-in panel, its "beside a static note" layout and the `#sign-in` scroll link described above are gone. Signed out, `#header-sign-in` goes to the `/sign-in` page. The note that briefly followed was removed as well. The layout, components and tests of that page are in specs/005-sign-in-page/plan.md.
