# 005 · Tasks

- [x] T-01 [P] The server serves the shop page at `/sign-in`. AC-9 (server), AC-13. Files: `shop/src/main/java/reconciliation/shop/ShopApplication.java`, `acceptance/src/test/java/reconciliation/acceptance/PagesIT.java`. Done when `PagesIT` requires the page at `/sign-in` and `/sign-in?next=x`, gets 404 at `/sign-in/` and `/other`, and passes. Owner: main session (one line plus the test). No dependencies.
- [x] T-02 [P] Sign-in page in the shop app, and its tests. FR-1 to FR-9, AC-1 to AC-8, AC-10, AC-12. Files:
  - new `frontend/shop/src/route.ts`;
  - `frontend/shop/src/App.tsx`, `Layout.tsx`, `messages.ts` (both languages) and `style.css`;
  - new `browser/signin.spec.js`.

  Tests come first: `signin.spec.js` fails against the current page. Done when the type check, the unit tests, the build and `signin.spec.js` pass. Owner: implementer. No dependencies.
- [ ] T-03 Existing browser tests follow the new page. AC-11. Files: `browser/flows.spec.js`, `browser/storefront.spec.js`, `browser/i18n.spec.js`, changed only as plan.md's "Existing tests" table lists. Done when the full `npm run test:compose` passes and `git diff main -- browser/` shows only the listed changes. Owner: implementer. Depends on T-02.
- [ ] T-04 Close. Amend spec 002: FR-7 and AC-1, AC-12 removed, plus change-log lines. Run `npm test`, `npm run build`, `mvn verify` and `npm run test:compose`, rebuild the demo, then run the final review. Owner: main session, test-runner and reviewer. Depends on T-01 to T-03.

Review: T-01 to T-03 together, three rounds, then the final feature round.
