# 002 · Implementation checklist

Approved 2026-12-23. [Spec](spec.md) and [plan](plan.md) govern every task. Every task must keep all 001 suites passing unchanged and follow the plan's "Contracts with the 001 tests".

- [x] T-01 Mock catalog and order mapping. FR-2, FR-4, AC-2 (filter), AC-4. Files `frontend/shop/src/catalog.ts`, `frontend/shop/src/catalog.test.ts`. Tests: `npm test`. Done when the mapping and filter tests pass and the type check is clean. Owner: local Qwen, falling back to quick-coder. Dependencies none.
- [x] T-02 [P] Product illustrations. FR-2, NFR-2, NFR-4. Files `frontend/shop/src/art.tsx`. Done when every `art` key in the catalog has an `aria-hidden` inline SVG and the type check passes. Owner: implementer. Depends on T-01 for the art keys.
- [x] T-03 Shop storefront, account and admin layout. FR-1 to FR-8, NFR-1, NFR-3, NFR-4, AC-1, AC-3, AC-5, AC-6, AC-9 to AC-11. Files `frontend/shop/src/{App,AccountView,RunsView,components,Storefront,Layout}.tsx` (`Layout.tsx` was extracted in review round 3), `frontend/shop/src/style.css`, `frontend/shop/index.html`. Done when the build passes and the 001 browser suite passes. Owner: implementer. Depends on T-01 and T-02.
- [x] T-04 [P] Operator page as the Ledgerline sandbox. FR-9, NFR-1 to NFR-4, AC-8, AC-10. Files `frontend/operator/**`. Done when the build passes and the operator test in the 001 browser suite passes. Owner: implementer. Dependencies none.
- [x] T-05 Storefront browser tests. AC-1 to AC-3, AC-5, AC-6, AC-8 to AC-11. Files `browser/storefront.spec.js`. Read only against the shared Compose project. Done when `npm run test:compose` passes both files. Owner: implementer. Depends on T-03 and T-04.
- [x] T-06 Verify and close. AC-7. Run `npm test`, `npm run build`, `mvn verify` and `npm run test:compose`. Update the README if needed, then run the final review. Owner: test-runner, then the reviewer. Depends on T-01 to T-05.

## Verification · 2026-12-23

- 36 unit tests pass, and the build produces one script and one stylesheet per page.
- `mvn verify` against PostgreSQL 17: 81 tests and nothing skipped, including PagesIT.
- `npm run test:compose`: 19 passed, 8 of them from the unchanged 001 suite and 11 from spec 002.
- Three code review rounds and a final feature review found no blockers or majors. The accepted findings were fixed.
- Known nits: three unused class names, `orders-panel`, `wallet-chip-label` and the operator `time`. They are harmless and were left to avoid another full run.
