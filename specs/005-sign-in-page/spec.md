# 005 · Sign-in page

Status: built 2026-12-24.

## Problem and scope

Signed out, the shop page shows its sign-in form below the whole catalog. Spec 002 added a header link that scrolls down to it (FR-7, AC-12). The owner wants sign-in on a page of its own instead. The storefront stays clean, and sign-in has its own address that can be linked to.

**Goals.**
- Sign-in has its own page, separate from the storefront.
- The header link goes to that page.
- The storefront no longer contains a sign-in form.

**Non-goals.**
- No change to how sign-in works: the same `/login` request, session, cookies and error handling.
- No change to the operator page, which keeps its own sign-in.
- No registration, password reset or "remember me".
- No change to the shopper and admin views once signed in.

## Scenarios

- **UF-1.** A visitor browses the catalog, presses **Sign in** in the header, lands on the sign-in page, signs in as `shopper` and is back on the storefront with their account.
- **UF-2.** An admin opens the sign-in page directly, signs in and sees the back office.
- **UF-3.** A shopper signs out and lands on the sign-in page.
- **UF-4.** A signed-in tab's session ends, which the shop detects through a 401 or 403 reply or a different username in `/api/account`. Causes include another tab signing out or in as someone else, and an expired cookie. The tab shows the sign-in page with the existing message.

## Functional requirements

| ID | Requirement |
|---|---|
| FR-1 | The shop has a sign-in page at `/sign-in`. It shows the store header (brand and language switcher), the existing sign-in panel (title, intro text, Username, Password, the submit button and its feedback) and the store footer. It shows no catalog, search, category navigation or account data. |
| FR-2 | Signed out, the storefront at `/` shows the header and the catalog. It contains no sign-in form and no sign-in note. The header link (FR-3) is the way to the sign-in page. |
| FR-3 | Signed out, the storefront header shows a **Sign in** / **Войти** link to `/sign-in`. It is a link, not a button. It is not shown on the sign-in page itself, nor to a signed-in user. The brand logo leads to `/`. Both links change the page without a reload, unless a modifier key or a non-primary button asks the browser to open them its own way. |
| FR-4 | A successful sign-in leaves the sign-in page and shows `/`: the storefront with the account for a shopper, the back office for admin. Failed sign-in stays on the page with the existing messages. |
| FR-5 | Sign-out, and every way a session ends (a 401 or 403 reply, or a different username in `/api/account`), lead to the sign-in page. Where 001 shows a message ("Your session changed. Sign in to continue."), the sign-in page shows it. |
| FR-6 | A signed-in user who opens `/sign-in` is sent to `/`. |
| FR-7 | The browser's back and forward buttons move between the storefront and the sign-in page and show the right one. A reload of either address shows the same page. |
| FR-8 | Both pages use the shop's one script and one stylesheet. The language choice and the catalog's search state behave as they do today. |
| FR-9 | Whenever the sign-in page appears, from a link, sign-out, an ended session, a direct visit or Back, the Username field has focus. |

## Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-1 | No change to the shop's API, session handling, request guard or database. |
| NFR-2 | Everything that 001, 002 and 003 prove about sign-in, sessions, races, recovery, localization, accessibility and phone layout still holds. Tests that sign in at `/` change only where they sign in. Their other assertions stay. |
| NFR-3 | The sign-in page fits a 375 px phone with no sideways scrolling, and its controls show a visible focus ring. |
| NFR-4 | The page reaches first interaction as quickly as today: no extra script, stylesheet or request. |

## Acceptance criteria

| ID | Given | When | Then | Covers |
|---|---|---|---|---|
| AC-1 | A signed-out visitor | They open `/` | The header, categories and catalog are visible, and the header's Sign in link goes to `/sign-in`. There is no Username or Password field, no Sign in button and no sign-in note. | FR-2, FR-3 |
| AC-2 | A signed-out visitor on `/` | They use the header's Sign in link | The address becomes `/sign-in`, and the sign-in form is visible with no catalog or search. The header shows no Sign in link. | FR-1, FR-3 |
| AC-3 | A visitor on `/sign-in` | They sign in as shopper, or as admin | The address becomes `/`, and the shopper sees the storefront with their account, or admin sees the back office. | FR-4 |
| AC-4 | A visitor on `/sign-in` | They submit a wrong password | They stay on `/sign-in` and see "Sign-in failed." | FR-4 |
| AC-5 | A signed-in shopper | They sign out | The address becomes `/sign-in` and the form is shown. | FR-5 |
| AC-6 | Two tabs signed in as shopper | One signs out or signs in as other, then the first tab acts | The first tab shows `/sign-in` with "Your session changed. Sign in to continue." | FR-5 |
| AC-7 | A signed-in shopper | They open `/sign-in` | They are on `/` with their account. | FR-6 |
| AC-8 | A visitor who went from `/` to `/sign-in` | They press Back, then Forward, then reload | Back shows the storefront with `#header-sign-in`. Forward and the reload show the sign-in form with no catalog and no `#header-sign-in`. After a sign-in from there, Back does not return to the sign-in form, because sign-in replaces that history entry. | FR-7 |
| AC-9 | `/` and `/sign-in` | They load | Each loads only the shop's own script and stylesheet. `GET /sign-in` returns the shop page. | FR-8, NFR-4 |
| AC-10 | `/sign-in` at 375 px, in Russian and in English | It renders and a keyboard user tabs through it | No sideways scrolling, every control shows focus, and all text is translated. | NFR-3, FR-1 |
| AC-11 | The 001, 002 and 003 suites | They run with the changes listed in plan.md under "Existing tests" | They pass. No assertion outside that list changed. | NFR-1, NFR-2 |
| AC-12 | The sign-in page reached from the header link, after sign-out, after an ended session (401), and by a direct visit | It appears | Username has focus. | FR-9 |
| AC-13 | The shop server | `GET /sign-in?next=x` and `GET /sign-in`, then `GET /sign-in/` and `GET /other` | The first two return the shop page. The other two return 404, as unknown paths do today. | FR-1, Edge cases |
| AC-14 | A visitor who failed to sign in, or whose session ended | They leave `/sign-in` for `/`, and later open `/sign-in` again | The old message is gone. Each page change from a link starts at the top of the new page. | FR-4, FR-5, FR-7 |

## Edge cases

- A lost or failed `/login` reply on the sign-in page shows today's messages and keeps the user on the page.
- A top-up intent kept for replay after a lost reply (001 AC-12) still replays after the shopper signs in again through the sign-in page.
- A query string or fragment on `/sign-in` is ignored (AC-13).
- Any other unknown path stays as it is today (not found), including `/sign-in/` (AC-13).
- A role kept in the tab while its cookie has expired: the first `/api/account` reply is 401, which leads to the sign-in page with the message (FR-5, AC-6).

## Assumptions

- The address is `/sign-in`. `/login` is already the sign-in API path, so it cannot also be the page.
- Sign-out leads to the sign-in page rather than to the storefront. This keeps 001's behaviour of showing the sign-in form after sign-out.
- There is no return to the page the user came from: after sign-in the user always lands on `/`, which is the only page with content.
- This replaces 002 FR-7's sign-in panel on the storefront and its scrolling header link, and 002 AC-12. 002's spec and change log are amended. The header link is kept, but now goes to the new page.

## Open questions

- None blocking. The owner may prefer sign-out to return to the storefront instead (the assumption above).

## Change log

- 2026-12-24 · Created.
- 2026-12-24 · Spec review 1: the exact list of existing test changes replaces "only sign-in steps change". Ended sessions also cover 403 and an account mismatch. Username focus became FR-9 and AC-12. Server paths became AC-13. The brand link changes the page without a reload, and AC-8 names each step.
- 2026-12-24 · Approved by the owner, with sign-out leading to the sign-in page.
- 2026-12-24 · Code review 1: AC-14. A message on the sign-in page lasts until the visitor leaves for the storefront, and a page change from a link starts at the top.
- 2026-12-24 · Built: T-01 to T-04 done, with three code review rounds and a final review.
- 2026-12-24 · At the owner's request, the signed-out storefront has no sign-in note: FR-2 and AC-1 changed. The header link is the only way to the sign-in page from the storefront.
