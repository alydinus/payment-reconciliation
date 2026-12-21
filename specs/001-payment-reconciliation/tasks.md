# 001 · Implementation checklist

Approved 2026-12-21. [Spec](spec.md) and [plan](plan.md) govern every task. Each item requires the indicated checks, independent review, fixes and a scoped commit. Parallel work uses separate files.

T-01 to T-05 describe the first version, written in Go. T-06 to T-11 replaced it, so the `cmd` files they name exist only in the history up to commit e15aed0.

- [x] T-01 [P] Build the shop, wallet and durable reconciliation. Owner implementer. Dependencies none. FR-1 through FR-6, AC-1 through AC-12, AC-14, AC-15. Files `cmd/shop/**` except `web/**` and `*_test.go`, go.mod and go.sum. Done when the shop builds and API, restart and race checks pass.
- [x] T-02 [P] Build the mock operator and demo controls. Owner implementer. Dependencies none. FR-2, FR-3, FR-7, AC-1 through AC-5, AC-9 through AC-12, AC-14, AC-15. Files cmd/operator/**. Add operator tests. Done when delivery controls, registration replay and paged listing work independently of the shop.
- [x] T-03 [P] Build the shopper page, run history and reproducible runtime. Owner implementer. Dependencies none. FR-1 through FR-8, AC-1 through AC-4, AC-6 through AC-9, AC-13. Files cmd/shop/web/**, Dockerfile, compose.yaml, docker/**, .env.example, .gitignore, scripts/setup*. Add browser tests under browser/**. Done when a clean demo can start and browser flows pass.
- [x] T-04 [P] Verify money invariants, delivery failures and recovery. Owner implementer. Depends on agreed HTTP contracts, final execution after T-01 through T-03. FR-1 through FR-7, AC-1 through AC-12, AC-14, AC-15. Files `cmd/shop/*_test.go`. Add real PostgreSQL integration, concurrent HTTP, restart, load and failure tests. Done when the verification matrix has reproducible evidence.
- [x] T-05 Document and rehearse handover. Owner quick-coder. Depends on T-01 through T-04. FR-8, AC-13. Files README.md, docs/HANDOVER.md and scripts/export*. Verify clean setup, diagnostics, race evidence and sanitized session manifest. Done when rehearsal and export checks pass.

### Rewrite in Java and React

- [x] T-06 Rewrite the operator in Spring Boot. Depends on nothing. FR-2, FR-3, FR-7. Files `common/**`, `operator/**`. Done when the ported operator tests pass.
- [x] T-07 Rewrite the shop in Spring Boot. Depends on T-06 for `common`. FR-1 through FR-6. Files `shop/**`. Done when the ported scenarios pass.
- [x] T-08 Rewrite both pages in React and TypeScript. Depends on the HTTP contracts. FR-1, FR-4 through FR-7. Files `frontend/**`. Done when the type check, unit tests and unchanged browser tests pass.
- [x] T-09 Port every Go scenario against real PostgreSQL. Depends on T-06 and T-07. AC-1 through AC-12, AC-14, AC-15. Files `acceptance/**`, `operator/src/test/**`, `common/src/test/**`. Add mixed-load tests in place of the race detector. Done when nothing is skipped.
- [x] T-10 Prove that existing databases keep working. Depends on T-06 and T-07. NFR-1, NFR-2. Done when both services continue from databases that the Go version left behind mid-scan and mid-delivery.
- [x] T-11 Replace the runtime, CI and documents, then remove the Go code. Depends on T-06 through T-10. FR-8, AC-13. Files Dockerfile, compose.yaml, scripts/setup*, .github/**, README.md, docs/HANDOVER.md, `cmd/**`, go.mod, go.sum. Done when a clean checkout starts healthy and every suite passes.

## Shared contracts

Maven project reconciliation, Java 25, Spring Boot. Each process applies embedded schema on startup. Environment DATABASE_URL, LISTEN_ADDR (:8080 shop, :8081 mock), OPERATOR_URL, SHOP_URL, SERVICE_TOKEN, WEBHOOK_SECRET, SHOPPER_PASSWORD, OTHER_PASSWORD, ADMIN_PASSWORD. POST /login JSON username (shopper, other, admin) and password sets session. Shop serves its page at / and assets under /web/. Mock serves its page at /demo and assets under /demo/assets/. Use plan camelCase fields. Operator GET /payments returns payments, next (0 at end), upper. Query after, limit, upper. Signature headers X-Timestamp (Unix seconds), X-Signature (hex), bearer service token. Mock POST /demo/mode with mode auto or manual, POST /demo/payments/{shopRef} with status confirmed or failed and delivery immediate, withheld, dropped or replay. GET /demo/payments returns payments. Shop account fields balanceCents, topUps, orders, attempts, entries. Resources have id, amountCents, status, createdAt. Entries use deltaCents, source, topUpId, orderId, runId. Runs list returns runs. Errors use error. Shop SCHEDULER_DISABLED=true pauses periodic scans for tests. Seed order IDs stable across fresh fixtures.

## Verification of the first version · 2026-12-21

- T-01 to T-04 passed Go vet, PostgreSQL integration tests and four Chromium tests in isolated Compose projects. See [handover evidence](../../docs/HANDOVER.md).
- T-05 passed clean startup on separate ports, replay verification and two export tests. The separate local JSONL snapshot covers the orchestrator and 15 related agent sessions through final review. The export call itself has no response in its own snapshot. The manifest retains the manual review flag before external sharing.
- Three sequential reviews covered conformance, risks and maintainability. Regression checks cover malformed records, interrupted scans, stale tabs, lost acknowledgements and retry limits. Final integration review found no blockers or major gaps.

## Verification of the rewrite · 2026-12-21

See [handover evidence](../../docs/HANDOVER.md#evidence). Unlike T-01 to T-05, the rewrite has not had an independent review yet.
