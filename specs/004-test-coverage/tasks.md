# 004 · Implementation checklist

Approved 2026-12-23. [Spec](spec.md) and [plan](plan.md) govern every task. No task changes production code (spec NFR-1) or an existing assertion (NFR-2). Reviews run per batch, grouped by area: batch A is the Java and CI work (T-01, T-03, T-04, T-07), batch B is the page and browser work (T-02, T-05, T-06, T-08, T-11), and each batch gets at least three rounds. Then T-09 gets one documentation round, and the feature gets a final round.

## Batch A

- [ ] T-01 Java coverage tooling. FR-1, AC-1, AC-2.
  - Files: `pom.xml`, `acceptance/pom.xml` and the `coverage` profile. `acceptance/src/test/java/reconciliation/acceptance/{Coverage.java (new),ServiceProcess.java}`, with `Fixture.java` only if `kill` needs it. `.gitignore` if needed.
  - Tests: `mvn verify -Pcoverage` and `mvn verify` with the databases.
  - Done when the aggregate report exists under `acceptance/target/site/jacoco-aggregate/` (or the documented fallback path), shop classes are counted, the `RequestGuard` cross-origin branch is covered, `kill()` is idempotent, and the uninstrumented run is unchanged.
  - Owner: implementer. Dependencies: none.
- [ ] T-02 [P] Page test tooling. FR-2, AC-3.
  - Files: `frontend/{package.json,package-lock.json,vite.config.ts}`, `frontend/test/fakeServer.ts` (new), `.gitignore`.
  - Tests: `npm test`, `npm run coverage` and `npm run build`.
  - Done when coverage lists every source file, the existing 122 tests still pass in `node`, and a smoke component test renders `<App/>` under jsdom.
  - Owner: implementer. Dependencies: none.
- [ ] T-03 [P] Unit tests in `shop` and `common`. FR-5, FR-4 (unit part), AC-6.
  - Files: `shop/src/test/java/reconciliation/shop/{SessionsTest,RequestGuardTest,ReferencesTest,OperatorClientTest}.java` and `common/src/test/java/reconciliation/common/{SignaturesTest,ErrorHandlerTest}.java`. Add more of these where the plan names them.
  - Tests: `mvn test -pl shop,common -am` with no database variables.
  - Done when all pass and none is skipped.
  - Owner: implementer. Dependencies: none.
- [ ] T-04 Scenario gap tests. FR-4, plan "Java gap tests".
  - Files: `acceptance/.../ContractsIT.java` (new), `RulesIT.java` (new methods only), and `OperatorContractTest.java` / `AuthenticationTest.java` (new methods only).
  - Tests: `mvn verify -Pcoverage -pl acceptance -am -Dit.test=ContractsIT+RulesIT`, then the full run.
  - Done when the new tests pass, and the uncovered list from the T-01 report is reduced to the planned exclusions. Hand the remainder to T-07.
  - Owner: implementer. Depends on T-01 and T-03.

## Batch B

- [ ] T-05 Shop component tests. FR-6 (shop), AC-7.
  - Files: `frontend/shop/src/{intents.test.ts,api.test.ts,App.test.tsx,RunsView.test.tsx,Storefront.test.tsx}` (new).
  - Tests: `npm test` and `npm run coverage`.
  - Done when every FR-6 shop flow has a titled test.
  - Owner: implementer. Depends on T-02.
- [ ] T-06 [P] Operator and language component tests. FR-6 (operator, language).
  - Files: `frontend/operator/src/App.test.tsx` and `frontend/shared/src/LangContext.test.tsx` (new).
  - Tests: `npm test`.
  - Owner: implementer. Depends on T-02.
- [ ] T-07 Coverage check script, floors, exclusions and CI. FR-3 (checker), FR-7, AC-4, AC-5, AC-8.
  - Files: `scripts/{coverage-check.mjs,coverage-check.test.mjs}`, `coverage-floor.json`, `coverage-exclusions.json`, `.github/workflows/tests.yml`.
  - Tests: `node --test "scripts/*.test.mjs"` and `floor` on the real reports.
  - Owner: implementer. Depends on T-01, T-02 and T-04. The matrix it checks comes from T-09, so `trace` is first tested against fixtures.
- [ ] T-08 [P] Flaky browser tests. FR-8, AC-9.
  - Files: `browser/{run-compose.mjs,storefront.spec.js,flows.spec.js}`, helpers and setup only.
  - Tests: per plan AC-9.
  - Owner: implementer. Dependencies: none.

- [ ] T-11 Operator page bug fixes. AC-14 (NFR-1 bug-fix rule).
  - Files: `frontend/operator/src/{App.tsx,messages.ts,App.test.tsx,messages.test.ts}`.
  - First, tests that fail on the current code. Then the fix.
  - Tests: `npm test`, `npm run typecheck` and `npm run build`. Browser suites unchanged and passing at T-10.
  - Owner: implementer. Depends on T-06.

## Close

- [ ] T-09 Traceability matrix and coverage docs. FR-3, AC-4.
  - Files: `docs/TRACEABILITY.md`, `docs/COVERAGE.md`, README (Verify section) and HANDOVER (evidence).
  - Done when `coverage-check trace` passes.
  - Owner: quick-coder. Depends on T-04 to T-08.
- [ ] T-10 Verify and close. AC-2, AC-5, AC-10 to AC-13.
  - Run every suite, record the durations and evidence, run the final review, and tick everything.
  - Owner: test-runner, then the reviewer. Depends on everything above.
