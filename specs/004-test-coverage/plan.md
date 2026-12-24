# 004 · Implementation plan

**Approved** · 2026-12-23 · [Spec](spec.md)

## Architecture

There are three independent pieces. Each has its own report and the same gate:

1. **Java coverage** (FR-1). JaCoCo in a Maven profile `coverage`, plus a coverage hook in the acceptance harness for the service processes.
2. **Page coverage and component tests** (FR-2, FR-6). Vitest with the V8 provider over all sources, and React Testing Library under jsdom.
3. **Traceability and floors** (FR-3, FR-7). A Markdown matrix and one small Node script that checks it and the coverage floors.

The gap tests (FR-4, FR-5) are chosen from the exact report of piece 1, not from the lower-bound measurement in the spec.

## Java coverage

### Unit and in-process tests

The parent `pom.xml` gets a profile `coverage` with `jacoco-maven-plugin` 0.8.14 `prepare-agent`. Surefire in `common`, `operator` and `shop` then writes `target/jacoco.exec`. The profile sets `includes=reconciliation.*` so Spring and the JDK are not instrumented. Surefire's existing `argLine` is unset today, so no merge is needed. If one appears, use `@{argLine}`. `acceptance` skips `prepare-agent` (`<skip>true</skip>` in its profile configuration), so harness calls into `common`, such as `DatabaseUrl` in `TestDatabase`, never count as product coverage.

### Service processes

The acceptance scenarios start `shop.jar` and `operator.jar` through `ServiceProcess.launch` and end them only through `ServiceProcess.kill()`, which calls `destroyForcibly()`. JaCoCo writes its file at JVM shutdown, which a forced kill skips. So:

- In the profile, `maven-dependency-plugin` copies `org.jacoco:org.jacoco.agent:0.8.14:runtime` to `acceptance/target/jacoco/jacocoagent.jar`. Failsafe passes two system properties as absolute paths built from `${project.build.directory}`, because the services run with `target` as their working directory: `coverage.agent` (the agent) and `coverage.file` (`acceptance/target/jacoco-services.exec`).
- A new `Coverage` helper in the harness owns **one** loopback collector per failsafe JVM, bound on port 0 before the first launch. That removes any port race between the four parallel scenario threads. When `coverage.agent` is set, `launch` adds `-javaagent:<agent>=output=tcpclient,address=127.0.0.1,port=<collector>,includes=reconciliation.*,sessionid=<service>-<uuid>` before `-jar`, and logs one line naming the agent. Without the property nothing changes, and no line is logged (AC-2).
- The collector accepts each agent connection and keys it by the session ID it reports. `kill()` asks that connection for a dump (`RemoteControlWriter.visitDumpCommand`), waits up to 2 seconds for the data to arrive, and only then calls `destroyForcibly()` as today. Data is merged into an `ExecutionDataStore` and saved to `coverage.file` under a JVM-wide lock, at each dump and at JVM exit, so parallel scenarios cannot corrupt the file. The crash semantics are unchanged: the dump happens before the kill, and the kill is still forced.
- `kill()` becomes idempotent. It dumps only if `process.isAlive()` and that process has not been dumped yet. That matters because `Fixture.close()` kills processes that `killShop()` already killed, and `awaitReady` kills a process that died during startup. A failed dump of a live process prints one line to stderr and never fails the scenario.
- `org.jacoco:org.jacoco.core` is a test-scope dependency of `acceptance` at all times, so the harness compiles without the profile. Only the agent is profile-specific.

### Report

In the profile, `acceptance` runs `jacoco:report-aggregate` at `verify`. That merges `target/*.exec` of the reactor modules with `jacoco-services.exec` and produces `acceptance/target/site/jacoco-aggregate/{index.html,jacoco.xml,jacoco.csv}`. **Risk.** `acceptance` depends on `shop` and `operator` as `type=pom` with all exclusions, and `report-aggregate` might then not see their classes. T-01 verifies this first. The fallback is an `exec`/antrun step that calls `org.jacoco.cli` `report` with the three `target/classes` directories. Either way, the output paths stay the same.

Command: `mvn verify -Pcoverage` (with the database variables, as today).

## Page coverage and component tests

### Tooling

`frontend/package.json` gets these development dependencies, pinned exactly as the existing ones are: `@vitest/coverage-v8` (matching vitest 4.1.12), `jsdom`, `@testing-library/react`, `@testing-library/dom` and `@testing-library/user-event`, each at the newest version that supports React 19.3 and Vitest 4.1. No runtime dependency changes.

`vite.config.ts`, test mode:

- `include: ["{shop,operator,shared}/src/**/*.test.{ts,tsx}"]`, and `plugins: [react()]` in test mode as well.
- The environment stays `node`. Component test files opt in with a `// @vitest-environment jsdom` first line, so the existing pure tests run as before.
- `coverage`: provider `v8`, `include: ["{shop,operator,shared}/src/**/*.{ts,tsx}"]`, `exclude: ["**/*.test.*"]`, reporters `text`, `html` and `json-summary`, `reportsDirectory: "coverage"`.
- A script `"coverage": "vitest run --coverage"`. `npm test` stays as it is.

`coverage/` goes into `.gitignore`. `tsconfig.json` already includes the three folders, so the new `.test.tsx` files are type-checked.

### Network and storage doubles

The tests use no mocking library. A small test helper, `frontend/test/fakeServer.ts`, replaces `globalThis.fetch` with a route table (`method path → (request) → {status, body}`). It records every request with its headers, and can return a pending promise, a thrown error (a lost reply) or a status. jsdom provides `sessionStorage` and `localStorage`, which are cleared after each test. Each test renders the real component tree (`<App/>` inside the real language provider). Polling uses real timers, and assertions use `findBy*` and `waitFor`. Where a test must control the poll interval, it uses `vi.useFakeTimers({ shouldAdvanceTime: true })`.

### Files and flows

| File | Flows |
|---|---|
| `shop/src/intents.test.ts` | 001 AC-12. The key is reused after a thrown error or a 5xx, dropped after a 2xx or 4xx, and `denied` on 401 or 403. The key is per user and per intent. |
| `shop/src/api.test.ts` | `X-Shop-User`, `Content-Type` and `Idempotency-Key` headers, GET versus POST, and 204 parsing. |
| `shop/src/App.test.tsx` | UF-1 (sign-in, a top-up shows pending then confirmed, invalid amounts send no request), UF-5 (pay success, insufficient funds then retry, already paid), UF-6 (history signs and sources, balance in the header and wallet), 001 AC-9 (an account reply for another user, or a 401, signs the tab out with the session-changed message), sign-out, and 001 AC-12 at page level (a lost top-up reply, then a retry with the same key). |
| `shop/src/RunsView.test.tsx` (or via `App` as admin) | UF-3, UF-4, 001 FR-4. Start a run, show recovered credits with reference, amount and time, discrepancies, rejected notifications, `run_busy`. |
| `shop/src/Storefront.test.tsx` | 002 AC-2 and AC-3 at component level. Filtering, the empty state and clearing it, and a wishlist toggle that sends no request. |
| `operator/src/App.test.tsx` | UF-8 and 003 FR-10. Sign-in, the mode change sends `auto` or `manual`, a decision sends the status and delivery values, error replies are shown, and the counts match the records. |
| `shared/src/LangContext.test.tsx` | UF-9. Russian by default, the switch changes `<html lang>` and the title, the choice is stored, and an unreadable store still renders. |

Titles carry the IDs, as in the existing suites, for example `"004 UF-5 | insufficient funds leaves the order retryable"`.

## Java gap tests

T-01's exact report produces the uncovered list. The candidates from the lower-bound run, grouped by where they will live:

**`shop/src/test` (new, no database, FR-5).** `shop/pom.xml` already has `spring-boot-starter-test` at test scope.

- `common/src/test/.../SignaturesTest`: `sign`, `verify`, `matches` and the webhook form, including a malformed hex signature and null input. `ErrorHandlerTest` calls the handler methods directly for 404, 405 with `Allow`, storage failure (503) and the unexpected failure (500). Only a unit test can reach the 500 path, because `requireCleanLog` rejects a service log with ` ERROR `.

- `SessionsTest`: wrong password, unknown user, null user, tampered signature, expired cookie, non-numeric expiry, wrong number of parts, a mismatched `X-Shop-User` gives `identity_mismatch`, shopper versus admin gives `forbidden`, and the cookie attributes.
- `RequestGuardTest` (spring-test `MockHttpServletRequest`): a cross-origin POST gives 403 `invalid_origin` JSON, a same-origin POST passes, the webhook path is exempt, GET is exempt, a missing or empty Origin passes, and `Cache-Control: no-store` is always set.
- `ReferencesTest`, plus `OperatorClientTest` against a JDK `HttpServer` stub: a registration reply that does not match gives `OperatorException`, `payments` that is not a list, and non-2xx statuses.
- The webhook freshness check (`WebhookController.isAuthentic`, private) is tested at scenario level in `ContractsIT`. No production visibility changes for testing.

**`acceptance`, new `ContractsIT` (real services and PostgreSQL).**

- The JSON error contract on both services: an unknown path gives 404 `not_found`, a wrong method gives 405 `method_not_allowed` with `Allow`. Malformed JSON bodies on login, top-up, pay, reconciliation start, webhook and the operator endpoints. An invalid UUID in a path or in `Idempotency-Key`. A webhook missing its signature or timestamp, a non-numeric timestamp, and an invalid event ID. Operator `invalid_delivery`, an invalid decision and a registration body that does not match its path. A wrong operator admin password and `Sec-Fetch-Site: cross-site`.
- The shop's storage failure gives 503: this is already reached by the `RAISE EXCEPTION` trigger in `AcceptanceIT` (AC-12) and in `RulesIT`. The operator's 503 uses the same trigger pattern on an operator table, applied to the scenario's own database. `/readyz` returning 503 uses `ALTER DATABASE … ALLOW_CONNECTIONS false` plus `pg_terminate_backend`, which also holds for the `postgres` superuser that the fixtures connect as. The test then restores the database.

**`RulesIT` additions (scan robustness, 001 FR-3, using `FaultProxy.editPages` and `intercept`).**

- A page whose cursor breaks the contract makes the run fail with `invalid_cursor`.
- A malformed payment record is recorded as a discrepancy, and the scan continues.
- A 400 on a resumed cursor clears the saved progress and runs a full scan.
- A run start while the coordinator lock is held returns `run_busy` with the active run ID when one is visible.

**Exclusions.** These are expected, and each is confirmed against the report:

- `GeneralSecurityException` when HMAC-SHA256 is unavailable, and `IOException` from reading packaged resources: unreachable on a supported JDK.
- `Reconciler.stop` and the shutdown branches of `AutoConfirmation` and `Registrations`: they run only on a graceful shutdown. The harness ends services with a forced kill by design (001 plan), and Windows has no graceful signal. Graceful shutdown is not a requirement of 001.
- `InterruptedException` handlers, except in `Workers` and `Outbound`, which `WorkersTest` and `OutboundTest` cover.
- `Pools` partial-construction cleanup.

The list goes to `docs/COVERAGE.md` as a table and to a machine-readable `coverage-exclusions.json`, keyed by class and method, with an optional source-text marker rather than line numbers that move with edits. Partly covered branches are listed the same way.

## Traceability and floors

### `docs/TRACEABILITY.md`

The matrix has one table per source: UF-1 to UF-10, then 001, 002, 003 and 004 FR, NFR and AC. Each row has the columns `ID | Level | File | Evidence`, with one row per test, and several rows per ID are allowed. Level is one of `unit`, `component`, `service`, `browser`, `docs` or `command`. For `command`, Evidence is the command, and the check only requires the file to exist. 001 FR-8 and AC-13, which are about handover material, map to the exporter tests and `docs`.

### `scripts/coverage-check.mjs`

This is Node 22 with no dependencies. It has two subcommands and a test, `scripts/coverage-check.test.mjs`, run with `node --test scripts`.

- `trace`. It parses the matrix and checks that each referenced file exists and contains the title as a literal string: a JUnit `@DisplayName`, or a Vitest or Playwright `test("…"` or `describe("…"` title. It also parses the FR, NFR and AC tables of `specs/00{1,2,3,4}-*/spec.md` and the UF table of 004, and requires every ID in the matrix. It exits non-zero and lists every problem (AC-4).
- `floor --java <jacoco.xml> --pages <coverage-summary.json>`. It compares raw coverage against `coverage-floor.json` (`{ "java": { "line": 93, "branch": 85 }, "pages": { "line": 85 } }`, raised to the measured values at close). With `--list-uncovered`, it prints every uncovered line and every partly covered branch whose method is not in `coverage-exclusions.json`, for the AC-5 check at close. On a fall below a floor it exits non-zero and names the metric (AC-8).

### CI (`.github/workflows/tests.yml`)

- `java` job: `npm run coverage` in place of `npm test`. Then `mvn … verify -Pcoverage`, then `node scripts/coverage-check.mjs floor …` and `… trace`. Upload both HTML reports as an artifact. Add `ContractsIT` and the shop unit test reports to the "required to have run" list.
- `exporter` job: unchanged. The script tests run in the `java` job (`node --test "scripts/*.test.mjs"`), because Node is already set up there.

## Flaky browser tests (FR-8)

- `run-compose.mjs` passes its extra arguments through to `playwright test`, so `npm run test:compose -- storefront.spec.js:404 --repeat-each=10` works.
- `storefront.spec.js`, the edge-case helper `routeAccount`: replace the bare `unroute()` with `page.unrouteAll({ behavior: "wait" })`, or `unroute(url, handler)` followed by awaiting in-flight handlers. Only the helper changes.
- `flows.spec.js`, the 2-second visibility check on a cold stack: the threshold is the 001 AC-1 requirement and stays. It measures `visibleAt - updatedAt`, so it includes the page's poll delay and the first, not yet compiled, credit path in a fresh JVM. A warm-up removes the second part. Add a warm-up to the test's setup that changes no data other tests read: load both pages, sign in and out, and poll `/api/account`. If one run over 10 still exceeds it, record the measured numbers and raise it with the user rather than loosen the assertion.

## Test strategy (evidence per AC)

| AC | Evidence |
|---|---|
| AC-1 | T-01 run: the report shows shop classes, and the cross-origin rejection branch of `RequestGuard.doFilterInternal` is covered. Checked by hand at T-01 and again at close. |
| AC-2 | `mvn verify` without `-Pcoverage`: the same per-class test counts as the baseline, taken from the surefire and failsafe reports of the base commit, and the service command lines show no `-javaagent` (logged by the harness only when coverage is on). |
| AC-3 | `npm run coverage` lists `shop/src/main.tsx` and `operator/src/main.tsx`. |
| AC-4 | `scripts/coverage-check.test.mjs`: a fixture matrix with a renamed title and a dropped AC fails with both named, and the real matrix passes. |
| AC-5 | `coverage-check floor … --list-uncovered` prints nothing at close, and the floors hold. |
| AC-6 | `mvn test -pl shop -am` with no database variables, and the surefire report has no `<skipped`. |
| AC-7 | `npm run coverage` and the floor check, with component test titles per the FR-6 list. |
| AC-8 | `scripts/coverage-check.test.mjs`: a below-floor fixture exits 1 naming the metric. CI wiring is reviewed. |
| AC-9 | `npm run test:compose -- storefront.spec.js:404 --repeat-each=10`, then five full `npm run test:compose` runs, each on a fresh stack (flows needs a fresh shopper). |
| AC-10 | The full run of every suite at close, plus `git diff <base> -- '*.spec.js' '*IT.java' '*Test.java' '*.test.ts'`, reviewed for assertion changes. |
| AC-11 | Each new Vitest file with `--sequence.shuffle`, each new Java class with random method order, and a search of the new sources for waiting sleeps. |
| AC-12 | The durations of both `mvn verify` runs and of `npm run coverage`, recorded in `docs/COVERAGE.md`. |
| AC-13 | `git grep` and a search of the reports for password values. |

## Trade-offs and rejected alternatives

- **`JAVA_TOOL_OPTIONS` agent with a file destination.** Rejected: it instruments Maven itself and loses all data at a forced kill. This was measured: shop showed 0%.
- **A `tcpclient` collector that dumps every second.** Rejected: it loses the last second before each kill, which was measured as false gaps in `RequestGuard`.
- **Ending services gracefully so that JaCoCo writes on exit.** Rejected: it changes 001's crash semantics, and Windows has no SIGTERM.
- **Coverage in a separate CI job.** Rejected for now: it doubles the Java job's time. Instrumentation slows the services slightly. The full instrumented suite passed locally, including AC-1's 2-second check. As a result, CI runs the timing assertions only under the agent, and the uninstrumented run is checked locally at close (AC-2). If CI shows timing flakes under the agent, split the job and keep requirement evidence uninstrumented.
- **One agent `tcpserver` port per service.** Rejected: reserving a port and then releasing it races between parallel scenarios, and an agent that cannot bind aborts the JVM.
- **Measuring the built bundles in Playwright through V8 coverage and source maps.** Rejected: Chromium only, the bundles are served from jars, and source-map remapping adds fragile tooling. Component tests give attributable page coverage. Playwright stays the proof on the real stack.
- **MSW for network mocking.** Rejected: one more dependency, and a `fetch` route table is enough for two pages.
- **A 100% target.** Rejected: it forces contrived tests for unreachable code. Exclusions with reasons are reviewable instead.

## Change log

- 2026-12-23 · Created.
- 2026-12-23 · Spec review round 1:
  - a harness-owned collector with idempotent dumps;
  - absolute paths;
  - no agent in the acceptance JVM;
  - `SignaturesTest` and `ErrorHandlerTest`;
  - storage outages through triggers and `ALLOW_CONNECTIONS`;
  - XML-based floors on raw coverage;
  - exclusions keyed by method;
  - `describe` titles and command evidence;
  - pass-through in `run-compose.mjs`;
  - fresh-stack repeats.
- 2026-12-23 · As built:
  - jsdom is pinned at 26.1.0, because jsdom 27 and later need Node 22.12, and the documented minimum is Node 22. Its parse5 dependency has an `npm audit` denial-of-service advisory. It is a development dependency that parses only our own fixtures.
  - The text coverage reporter uses `skipFull: false`, and `tsconfig.json` now also includes `frontend/test`.
  - `report-aggregate` sees the service classes because, in the profile only, `acceptance` redeclares `shop`, `operator` and `common` as `provided`.
  - The collector keys agents by the session ID of a first, empty dump.
  - The real-outage `/readyz` test was dropped: terminated connections make Spring log ERROR on the failed rollback, which the clean-log rule forbids. The trigger test covers the operator's 503, and the outage paths are excluded with that reason.
  - Exclusions are method-level and grouped by reason in `docs/COVERAGE.md`. Two lines are executed but reported as missed by JaCoCo (a probe after a throwing call).
  - The floors were raised to the measured values: Java 93% lines and 88% branches, pages 98% lines.
- 2026-12-24 · Merged with spec 005. The component tests sign in at `/sign-in`, the fake server returns each test to `/`, and the matrix covers spec 005. `WorkersTest` and `OutboundTest` cover interrupts, which CI reached only sometimes, so the Java line floor passed or failed by chance.
