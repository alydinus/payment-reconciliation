# 005 · Tasks

- [x] T-01 [P] The server serves the shop page at `/sign-in`. AC-9 (server), AC-13. Files: `shop/src/main/java/reconciliation/shop/ShopApplication.java`, `acceptance/src/test/java/reconciliation/acceptance/PagesIT.java`. Done when `PagesIT` requires the page at `/sign-in` and `/sign-in?next=x`, gets 404 at `/sign-in/` and `/other`, and passes. Owner: main session (one line plus the test). No dependencies.
- [x] T-02 [P] Sign-in page in the shop app, and its tests. FR-1 to FR-9, AC-1 to AC-8, AC-10, AC-12. Files:
  - new `frontend/shop/src/route.ts`;
  - `frontend/shop/src/App.tsx`, `Layout.tsx`, `messages.ts` (both languages) and `style.css`;
  - new `browser/signin.spec.js`.

  Tests come first: `signin.spec.js` fails against the current page. Done when the type check, the unit tests, the build and `signin.spec.js` pass. Owner: implementer. No dependencies.
- [x] T-03 Existing browser tests follow the new page. AC-11. Files: `browser/flows.spec.js`, `browser/storefront.spec.js`, `browser/i18n.spec.js`, changed only as plan.md's "Existing tests" table lists. Done when the full `npm run test:compose` passes and `git diff main -- browser/` shows only the listed changes. Owner: implementer. Depends on T-02.
- [x] T-04 Close. Amend spec 002: FR-7 and AC-1, AC-12 removed, plus change-log lines in 002's spec.md and plan.md. Run `npm test`, `npm run build`, `mvn verify` and `npm run test:compose`, rebuild the demo, then run the final review. Owner: main session, test-runner and reviewer. Depends on T-01 to T-03.

Review: T-01 to T-03 together, three rounds, then the final feature round.

- [x] T-05 Remove the storefront's sign-in note, at the owner's request. FR-2, AC-1, AC-10. Specs 005 and 002 amended first. Files: `frontend/shop/src/App.tsx`, `Layout.tsx`, `messages.ts` and `style.css`; `browser/signin.spec.js` and `storefront.spec.js`. Done when the note is gone, the header link is checked at 375 px, and the full suite passes. Owner: main session, then three review rounds and a final review. Added 2026-12-24.

## Verification · 2026-12-24

- Every new test failed first and passed after its change:
  - `signin.spec.js` (13 tests);
  - `PagesIT` "005 AC-9 AC-13";
  - both AC-14 tests.
- Type check, 122 unit tests and the build pass.
- `mvn clean verify` against PostgreSQL 17 passes 82 tests with none skipped (common 43, operator 16, acceptance 23), including the new `PagesIT` test.
- `npm run test:compose`: 42 passed.
- Three code review rounds found no blockers or majors. The accepted findings were fixed:
  - Round 1: an old message is cleared on a later visit, and a page change scrolls to the top.
  - Round 2: Back keeps its scroll place, late sign-in replies are ignored, the redirect is guarded, and the page has an `h1`.
  - Round 3: `currentPath()` is shared, the CSS has one column, spec 002's spec and plan are amended, and the late-reply test waits for the reply to be handled.
- Final feature review: no blockers or majors. It led to: AC-8 checks that sign-in does not grow the history, the plan's test table has AC-14, plan rows are corrected, 002 plan.md is marked inline, FR-9 is in numeric order, and `frontend/coverage/` is ignored.
- T-05 (note removal):
  - The AC-1 tests failed before the note was removed.
  - 122 unit tests pass.
  - `npm run test:compose`: 43 passed. One earlier run hit the known 001 2-second visibility flake at 2008 ms, and the rerun passed.
  - Three review rounds and a final review found no blockers. The one major was plan drift, now fixed. The sign-in intro now says orders appear on the storefront.

