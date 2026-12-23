# 003 · Implementation checklist

Approved 2026-12-23. [Spec](spec.md) and [plan](plan.md) govern every task. Every task keeps all 001 and 002 suites passing, with `browser/flows.spec.js` and `browser/storefront.spec.js` unchanged.

- [x] T-01 Shared i18n core. FR-1, FR-3, FR-7, FR-9, AC-3, AC-6 (parsing), NFR-3, NFR-5. Files `frontend/shared/src/{i18n.ts,LangContext.tsx,i18n.test.ts}`, `frontend/tsconfig.json`. Tests: `npm test`, `npm run typecheck`. Done when the unit tests for `readLang`, `saveLang`, money, plurals and `parseAmount` pass. Owner: implementer. Dependencies none.
- [x] T-02 Shop dictionaries, catalog text and format helpers. FR-4 to FR-9, AC-4, AC-7 (filter). Files `frontend/shop/src/{messages.ts,messages.test.ts,catalog.ts,catalog.test.ts,format.ts}`. Existing test cases in `catalog.test.ts` and `format.test.ts` are not edited, only new cases are added. Tests: `npm test`. Done when the key-equality, code-coverage (including extraction from `schema.sql` and `Outcome.java`), plural and filter tests pass. Owner: implementer. Depends on T-01.
- [x] T-03 Wire the shop page. FR-1 to FR-9, NFR-4, NFR-5. Files `frontend/shop/src/{main,App,Layout,Storefront,AccountView,RunsView,components}.tsx`, `frontend/shop/src/intents.ts` (only the `UNKNOWN_OUTCOME` text moves to the dictionaries), `frontend/shop/src/style.css`, `frontend/shop/index.html`. Done when `npm run build` passes and no English literal is left outside `messages.ts` and `catalog.ts`. Owner: implementer. Depends on T-02.
- [x] T-04 [P] Wire the operator page. FR-1 to FR-6, FR-10, NFR-4, NFR-5. Files `frontend/operator/**`. Done when `npm run build` and `operator/src/messages.test.ts` pass. Owner: implementer. Depends on T-01.
- [x] T-05 Browser tests. AC-1 to AC-3, AC-5, AC-7, AC-8, AC-10, AC-11, plus the English-pin probe. Files `browser/playwright.config.js`, `browser/i18n.spec.js`. Done when `npm run test:compose` passes all three spec files. Owner: implementer. Depends on T-03 and T-04.
- [x] T-06 Verify and close. AC-9. Run `npm test`, `npm run build`, `mvn verify` and `npm run test:compose`, and confirm with `git diff` that `flows.spec.js` and `storefront.spec.js` are unchanged. Update the README and the plan's status, then run the final review. Owner: test-runner, then the reviewer. Depends on T-01 to T-05.

## Verification · 2026-12-23

- `npm test`: 122 unit tests pass. `npm run typecheck` is clean. `npm run build` produces one script and one stylesheet per page, and both pages are `lang="ru"`.
- `mvn verify` against PostgreSQL 17: 81 tests, nothing skipped, including PagesIT.
- `npm run test:compose`, 7 full runs across the review rounds: 28 tests each (flows 8, i18n 9, storefront 11), all passing apart from two pre-existing flakes in the unchanged files:
  - `flows.spec.js:88`, once: the 2-second notification-visibility check ran 4 ms over on a freshly started stack.
  - `storefront.spec.js:404`, twice: `routeAccount` can `unroute()` while a poll is still in `route.fetch()`, and the late `fulfill` then fails with "Route is already handled!". This race is in the 002 test helper, not the app. NFR-1 forbids editing that file here. A follow-up should make the helper wait for in-flight handlers (for example `page.unrouteAll({ behavior: "wait" })`).
- `git diff 5f62dfc..HEAD` shows no change to `flows.spec.js`, `storefront.spec.js` or `format.test.ts`.
- Three implementation review rounds and a final feature review found no blockers or majors. Every accepted finding was fixed. Rejected: live cross-tab sync (FR-3), grouped pasted amounts (out of spec) and `.gitattributes` (pre-existing and out of scope).
