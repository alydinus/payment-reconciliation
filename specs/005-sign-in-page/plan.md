# 005 · Plan

## Shape

The shop page remains one single-page app with one script and one stylesheet (002 AC-8, 003 AC-10). It gets a second view, chosen by `location.pathname`:

| Path | Signed out | Signed in |
|---|---|---|
| `/` | Storefront with no sign-in panel or note. The header link leads to `/sign-in`. | Today's shopper storefront or admin back office |
| `/sign-in` | Sign-in view: store header (brand, language switcher), the existing `SignInPanel`, footer | Replaced by `/` (`history.replaceState`) |

A separate HTML page with its own bundle was rejected. Sign-in would then need a full page load and its own build entry, and the session state that `App.tsx` keeps (role, pending intents, feedback) would have to cross the page boundary.

A router library was rejected: two paths do not justify a dependency.

## Components

| File | Change |
|---|---|
| `shop/src/main/java/reconciliation/shop/ShopApplication.java` | `addViewController("/sign-in").setViewName("forward:/web/index.html")`. Nothing else on the server changes, and `RequestGuard` already allows a GET. |
| `frontend/shop/src/route.ts` (new) | `usePath()`: reads `location.pathname`, listens to `popstate`, and exposes `go(path, { replace })`, which uses `history.pushState` or `replaceState` and updates its state. Only `/` and `/sign-in` exist. Any other value counts as `/`, but the server only ever serves those two. |
| `frontend/shop/src/App.tsx` | Picks the view from the path and the role. Signed in on `/sign-in` → `go("/", { replace: true })`. Sign-in success → `go("/", { replace: true })`. `showRole(null)` → `go("/sign-in")`, keeping the existing feedback message. It is reached from sign-out, and from `request()` on a 401, a 403 or a different username in `/api/account`, which is how the 1-second poll notices other tabs. The existing state variable `history` is renamed `entries`, and every `pushState`/`replaceState` call stays in `route.ts`. |
| `frontend/shop/src/Layout.tsx` | `SignInPanel` owns the Username ref and focuses it when it mounts, whatever led there (FR-9). `SiteHeader` gets a `variant: "store" | "sign-in"`. The sign-in variant shows only the brand and the language switcher. The header link becomes `<a id="header-sign-in" href="/sign-in">`, and the brand `<a href="/">` stays as it is. Both call `go()` on a plain primary click, and leave modifier and non-primary clicks to the browser. The brand therefore no longer reloads the page, so the search state and feedback survive. The `goToSignIn` scrolling is removed. `SignInPanel` loses `hidden`. |
| `frontend/shop/src/messages.ts` | No new strings. The header link reuses `signIn.submit`, and the panel keeps its intro text. |
| `frontend/shop/src/style.css` | Layout of the sign-in view: the panel centred in one column. |

## Invariants

- **One sign-in form.** The form is rendered only in the sign-in view, so at most one "Sign in" button is ever on the page.
- **The path matches the view.** Every change of role or view goes through `go`, so the address and the view cannot disagree. Back and forward fire `popstate`, which updates the path state, and the view follows.
- **The session code stays.** `showRole`, the poll, the 401/403 and account-mismatch handling in `request()`, and the intent replay keep their logic. Only their final "show the form" step becomes a navigation.

## Failure handling

- A lost `/login` reply: the same feedback as today, and the user stays on `/sign-in`.
- A stale tab acting after another tab changed the account: the existing check signs the tab out and shows the message, then navigates to `/sign-in`.
- A reload on `/sign-in` while signed in: the role is restored from sessionStorage, and the user is sent to `/`.

## Tests

| AC | Evidence |
|---|---|
| AC-1, AC-2, AC-8, AC-9, AC-10 | `browser/signin.spec.js` (new), with titles prefixed `005`. |
| AC-3, AC-4, AC-5, AC-6, AC-7 | `browser/signin.spec.js`, plus the changed sign-in helpers of the 001, 002 and 003 suites. |
| AC-9 (server) | `PagesIT`: `requirePage(f.shopUrl, "/sign-in")`, which proves the shop page and its assets arrive. |
| AC-11 | Full `mvn verify` and `npm run test:compose`. `git diff` of `browser/*.spec.js` against `main` changes only the steps listed below. |
| AC-12 | `signin.spec.js`: Username has focus after the header link, a direct visit, a sign-out, and a 401 (a cookie cleared from the context). |
| AC-14 | `signin.spec.js`: "an old message is gone on a later visit, and a page change starts at the top", which also checks that Back keeps the storefront's scroll place, and "a sign-in that fails after the visitor left leaves no message for the next visit". |
| AC-13 | `PagesIT`: `requirePage` for `/sign-in` and `/sign-in?next=x`, and 404 for `/sign-in/` and `/other`. |

### Existing tests

Each of these changes, and nothing else in the three suites:

| Test | Change |
|---|---|
| `signIn` helpers in flows (14), storefront (26) and i18n (37) | Open `/sign-in` instead of `/`. |
| 001 flows: AC-9 (233), AC-12 (274), FR-5 and FR-6 (383) | None. Their sign-out or session-change checks find the form and `#login-feedback` on `/sign-in`, where the app has moved. |
| 002 AC-1 storefront (96–115) | The title becomes "…a sign-in link". `#login`, Username, Password and the button are expected **absent** on `/`. `#header-sign-in`, with `href="/sign-in"`, is expected **present**, and `#sign-in-note` **absent**. The other assertions stay. |
| 002 AC-9 storefront (256–281) | After sign-out (268), `#login` is checked on `/sign-in`, which is also checked for overflow. The signed-out storefront check at `/` stays. |
| 002 FR-1 storefront (283–296) | After sign-out (292), `#login` is visible on `/sign-in`, then the test goes to `/` and checks that the search is cleared and the product count is back. |
| 002 AC-12 storefront (404–436) | Removed. 005 AC-2, AC-8 and AC-12 replace it. |
| `expectEnglishShop` / `expectRussianShop` helpers in i18n (~160–170, and the Russian twin) | Split. The storefront part checks `/`. The sign-in part (button and `#signin-title`) checks `/sign-in`. Their callers, AC-2 (239–263) and AC-11 (613–625), run both parts. |
| 003 AC-1 i18n (210–217) | `#signin-title` and the "Войти" button are checked on `/sign-in`. The catalog checks stay on `/`. |
| 003 AC-2 i18n (254, new tab) | The new tab also opens `/sign-in` and checks the English form there. |
| 003 AC-3 i18n (280–291) | The "Sign in" button check runs on `/sign-in`. |
| 003 AC-10 i18n (593–594) | After sign-out, `#login` is visible on `/sign-in`, which is also checked for overflow at 375 px. |
| 003 NFR-1 i18n (663–665) | The view opens `/sign-in` for the "Sign in" button. |

The operator-page checks (flows 397–399, storefront 235–244 and 387–390, and i18n 46–48, 224–229, 562–563, 632–645 and 666–668) are unchanged: the operator keeps its own sign-in.
Spec 004 (PR #4) has component tests for the shop's sign-in that render the app at `/`. They merged second, so those tests now open `/sign-in` first. Their assertions follow FR-2: signed in, `#login` is absent instead of hidden, and the 002 AC-2 component test expects the Sign in link and no form on `/`.

## Trade-offs

- **Sign-out goes to `/sign-in`, not the storefront.** It keeps 001's tests meaning what they meant. Returning to the storefront would be equally valid, and it is a one-line change in `showRole` if the owner prefers it.
- **Client-side routing means `/sign-in` depends on the server forwarding it.** That costs one line in `ShopApplication`, and `PagesIT` proves it.

## Change log

- 2026-12-24 · Created.
- 2026-12-24 · Spec review 1: an exact list of existing test changes, routing for the brand link, focus on every entry to the sign-in view, the `history` variable renamed, and server path checks in `PagesIT`.
- 2026-12-24 · As built (T-02):
  - On `/sign-in` the hidden `#account` and `#operator` (with `#balance`), `#refresh-feedback`, `#identity` and `#sign-out` stay in the DOM, so 001's checks of an ended session hold unchanged.
  - The Username ref and its focus effect live in `SignInPanel` (`Layout.tsx`), whose mount covers every way in (FR-9).
  - Sign-out and an ended session push `/sign-in`, so Back from there shows the signed-out storefront.
  - `route.ts` uses `useSyncExternalStore`, and `followLink` holds the plain-click rule for both header links.
- 2026-12-24 · As built (T-03):
  - `expectRussianShop` had no sign-in part, so only `expectEnglishShop` was split, adding `expectEnglishSignIn`.
  - 003 AC-11 checks the storefront by keyboard on `/`, then opens `/sign-in`: Username has focus, Shift+Tab reaches EN with a focus ring, and Enter switches the form to English.
  - 003 AC-3 reaches the form through the header link, because a reload would lose the language that throwing storage could not save.
  - 002 FR-1 returns to `/` through the brand link, because a reload would clear the search anyway.
- 2026-12-24 · Code review 2:
  - `go()` scrolls to the top after the push, so Back returns to the storefront where the visitor left it.
  - The redirect off `/sign-in` also checks `currentRole`, so an ended session never depends on React rendering role and path together.
  - A sign-in reply that arrives after the visitor left `/sign-in` sets no message.
  - The sign-in title is the page's `h1`.
  - Known: a reload on `/sign-in` with a role left in the tab but an expired cookie shows the storefront briefly before the 401 leads back to `/sign-in`.
- 2026-12-24 · The sign-in note is removed at the owner's request: `SignInNote`, `signIn.noteLink` and `.signin-note` are deleted. The AC-2 and AC-14 tests use the header link, and AC-14 reaches it with a scripted click while the page is scrolled down.
- 2026-12-24 · Review round 2 of the note removal: the header link is now the only way to sign in, so AC-10 also checks it at 375 px in English and Russian. It must be visible and inside the viewport, and reachable by Tab from the brand with a focus ring.
- 2026-12-24 · Review round 3 of the note removal: the panel's intro text no longer says "here", because it shows only on `/sign-in`. It now reads "Your orders and store credit appear on the storefront after sign-in." / "После входа заказы и баланс появятся на витрине." Tests use the `headerLink` helper where they find the link by name.

