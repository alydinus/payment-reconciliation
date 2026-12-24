# 004 · Test coverage of the whole project

**Approved** · 2026-12-23 · [Assignment](../../docs/TASK.md) · [001](../001-payment-reconciliation/spec.md) · [002](../002-storefront-ui/spec.md) · [003](../003-localization/spec.md)

## Problem and scope

Every acceptance criterion of 001 to 003 already has a scenario, but nobody can say how much of the code those scenarios exercise or which requirement paths no test reaches. A measurement on 2026-12-23 showed the following:

- **Java.** The suite has 81 tests. Coverage is unmeasured, and the acceptance scenarios run the services as separate processes and end them with a forced kill, so ordinary coverage tools see nothing of the shop. A collector that dumped each process once a second measured at least 86.4% of lines and 76.9% of branches. That is a lower bound: it lost lines a scenario reached in the last second before a kill. For example, the cross-origin rejection that `RulesIT` checks showed as missed. The `shop` module has no tests of its own.
- **Pages.** The 122 unit tests cover the pure modules (catalog, formatting, dictionaries, i18n). Every React component, `intents.ts`, `api.ts` and `LangContext.tsx` is exercised only by Playwright, which measures nothing. Over all page sources, statements are at 24.5% and branches at 25.1%.
- **Reliability.** Two known flakes in the browser suite remain (spec 003, Verification).

**Goals.** Make coverage measurable in one command per stack, exactly and including the service processes. Trace every mandatory item of the assignment and every acceptance criterion of 001 to 003 to a named test. Close the gaps that matter: user flows, rejection paths, failure and recovery paths. Keep coverage from silently falling. Remove the known flakes.

**Non-goals.** No change to production behaviour, endpoints, schemas or page output. The only exception is a bug that a new test exposes, which follows the bug-fix rule in *Changes and discoveries*. No new runtime dependency. 100% is not a target: code that cannot be reached is listed with a reason instead of being tested artificially. These stay unmeasured: the built bundles in the browser, the Python exporter (its own tests stay as they are), `scripts/setup.{sh,ps1}` and `browser/run-compose.mjs`.

## User flows in scope

These come from the assignment's mandatory list (`docs/TASK.md`, *Должен включать* and *Ожидаемое поведение*). Each must be traceable to tests at the level where it can fail: unit, component, service scenario and browser.

| ID | Flow |
|---|---|
| UF-1 | Shopper signs in, enters an amount on the shop's own page, starts a top-up and follows pending → confirmed or failed. Invalid amounts are rejected before payment. |
| UF-2 | The operator's webhook credits the balance with no reconciliation needed. |
| UF-3 | A delayed or lost webhook, or one that arrives during a restart, is recovered by reconciliation, either on demand or periodically. The run shows what it recovered. |
| UF-4 | A late webhook after recovery leaves the balance unchanged. |
| UF-5 | Shopper pays an order from the balance and sees success or the specific rejection, then retries after topping up. |
| UF-6 | Shopper reads the balance, the states of top-ups and orders and the history of what changed the balance. |
| UF-7 | With $100 available, two simultaneous $80 payments for different orders: one succeeds, one is rejected for insufficient funds. |
| UF-8 | Operator uses the mock's controls (mode, confirm or fail, deliver, delay, withhold, drop, replay) and inspects its records. Admin inspects runs and rejected notifications. |
| UF-9 | Either page in Russian by default, with an EN switch that keeps state. |
| UF-10 | The service handles quiet periods and bursts: 100 confirmations from 20 concurrent senders, then a replay, with no missing or duplicate credit (001 NFR-3, AC-11), and mixed parallel load keeps every money rule (001 NFR-1). |

## Functional requirements

| ID | Required behaviour |
|---|---|
| FR-1 | One Maven command produces a combined Java coverage report (HTML, XML and CSV) over `common`, `operator` and `shop`. It merges unit tests, in-process contract tests and every service process the acceptance scenarios start. A forced kill loses no coverage data. Without the option, `mvn verify` behaves exactly as today. |
| FR-2 | One npm command in `frontend` produces a page coverage report over every `.ts` and `.tsx` source file of `shop`, `operator` and `shared`, including files no test imports. |
| FR-3 | A traceability matrix maps each UF-*, and each FR, NFR and AC of every spec, to the evidence that proves it: a test by file and title (`test`, `describe` or `@DisplayName`), or a command for criteria proven by running something. An automated check fails when a referenced title no longer exists in its file, or when any FR, NFR or AC ID of every spec is missing from the matrix. |
| FR-4 | Every requirement-relevant line or branch left uncovered by the exact measurement gets a test. This covers input validation and rejection replies, session and webhook authentication edge cases, the JSON error contract (404, 405, storage unavailable, internal error), scan robustness (invalid cursor, malformed operator record, deadline, cursor reset), reconciliation busy and shutdown handling, and registration retries. The storage-unavailable reply is tested on both services. Any remaining uncovered line, or partly covered branch, is listed in an exclusions table, by class and method, with the reason it cannot or need not be reached. |
| FR-5 | The `shop` module gets fast unit tests that need no database, for its pure logic: session cookies, the origin guard, references, webhook signature and freshness checks, and validation of operator replies. |
| FR-6 | Component tests render the real React components with a mocked network and cover the user flows at page level. On the shop: sign-in, sign-out and session change, top-up feedback, rejection of invalid amounts, the idempotency key kept across a lost reply (001 AC-12), payment success, insufficient funds and retry, already paid, history signs and sources, the admin runs view with recovered credits and discrepancies, and the visitor catalog. Also the quick amount that fills the field without submitting (002 AC-6), comma and dot amounts and the limit message (003 AC-6), and order rows shown as products with their real price (002 AC-5). On the operator page: mode, decision and delivery controls submit the documented values. The language provider switches and persists. |
| FR-7 | CI fails when Java or page coverage falls below a recorded floor. CI also fails when a database test is skipped, as today. |
| FR-8 | The known browser flakes are fixed in test code only, with assertions unchanged: the route race in the `storefront.spec.js` edge-case helper and the 2-second visibility check on a cold stack in `flows.spec.js`. `browser/run-compose.mjs` may change only to pass arguments through to Playwright. |

## Non-functional requirements

| ID | Constraint |
|---|---|
| NFR-1 | Production code and page output stay unchanged, except for bug fixes under the bug-fix rule, each recorded in the change log. Only development and test dependencies are added. |
| NFR-2 | Every existing test keeps its assertions. Only setup, helpers and test titles may change, and only where FR-8 or FR-3 needs it. |
| NFR-3 | New tests are deterministic. Races use barriers or held locks, never sleeps that guess timing. Each new test is independent of test order. |
| NFR-4 | Cost: the coverage run adds at most 40% to the Java job's duration. All page unit and component tests together finish in under 60 seconds locally. |
| NFR-5 | No secrets in tests, reports or logs. Tests use the existing fixture credentials. |

## Acceptance criteria

| ID | Given | When | Then | Covers |
|---|---|---|---|---|
| AC-1 | A clean checkout and a disposable PostgreSQL | The coverage command runs | The combined report exists and counts shop classes executed only inside service processes. The `RequestGuard` cross-origin rejection, which `RulesIT` reaches just before a kill, shows as covered. | FR-1 |
| AC-2 | The same checkout | `mvn verify` runs without the coverage option | The same tests run with the same results, and no agent is attached. | FR-1, NFR-2 |
| AC-3 | `frontend` | The page coverage command runs | The report lists every source file under `*/src`, including `main.tsx` files no test imports. | FR-2 |
| AC-4 | The traceability matrix | The check runs, and then runs against a copy with one test title renamed and one AC removed | It passes on the real matrix and fails on the copy, naming the title and the AC. | FR-3 |
| AC-5 | The final combined Java report | It is compared with the exclusions table | Every uncovered line and every partly covered branch is listed there with a reason. Raw coverage, before exclusions, is at least 93% of lines and 85% of branches. | FR-4 |
| AC-6 | No database configured | `mvn test -pl shop -am` runs | The shop unit tests run and pass, and none is skipped. | FR-5 |
| AC-7 | The component tests | `npm test` runs | Each FR-6 flow has a test titled with its UF or AC ID, and page coverage is at least 85% of lines over all sources. | FR-6, FR-2 |
| AC-8 | A coverage report below the floor | The floor check runs on it | It exits non-zero and names the metric. On the real report it passes. CI runs it in both the Java and page jobs. | FR-7 |
| AC-9 | The fixed helpers | The storefront edge-case test runs 10 times on one stack (`--repeat-each=10`), and `npm run test:compose` runs 5 times, each on a fresh stack | All pass. | FR-8 |
| AC-10 | All changes | `npm test`, `npm run build`, `mvn verify` with databases, `npm run test:compose` and the exporter tests run | All pass, nothing is skipped, and `git diff` of existing test files shows no changed assertion. | NFR-1, NFR-2 |
| AC-11 | The new tests | Each new test file runs alone and in a shuffled order (`--sequence.shuffle` for Vitest, `-Djunit.jupiter.testmethod.order.default=random` for Java), and the new sources are searched for `sleep`/`setTimeout` used to wait for an outcome | All pass, and no outcome waits on a fixed sleep. | NFR-3 |
| AC-12 | The Java job | It runs with and without `-Pcoverage` on the same machine, and the page tests run | The durations are recorded in `docs/COVERAGE.md`. The coverage run takes at most 40% longer, and the page tests take under 60 seconds. | NFR-4 |
| AC-13 | Reports, logs and new tests | They are searched for the fixture credentials from `.env` and for password values | None appears outside the existing fixture constants. | NFR-5 |
| AC-14 | The operator page, signed in, in either language | A request gets 401, a reply is lost, a reply is not JSON, or the server answers `invalid_mode` or `invalid_delivery` | After the 401, the sign-in form is shown again and the controls are hidden, with no reload. Every message is in the page's language: a lost or unreadable reply shows a translated network message, never the browser's or the parser's text, and both codes have Russian and English wording. | NFR-1 (bug fix), 003 FR-4, 003 FR-6, 001 FR-7 |

## Edge cases and failure scenarios

- A service process that dies on its own before the harness asks for a dump: its data since the last dump is lost. The report must still build, and the scenario fails as it does today.
- Two scenarios run at once, four per JVM. Coverage dumps from parallel service processes must not corrupt the shared data file.
- A test that exposes a real bug: stop, add the AC, fix under the bug-fix rule and record it.
- Unreachable code, for example HMAC-SHA256 missing from the JDK or an `IOException` reading a packaged resource: goes to the exclusions table, not into a contrived test.

## Assumptions

- The coverage floors apply to raw coverage. They start at the measured values after this work, rounded down to whole percent: no lower than 93% lines and 85% branches for Java (AC-5), and 85% lines for the pages (AC-7). The floor only moves up.
- Component tests use jsdom and React Testing Library as development dependencies. These are the established way to test React components, and they are not shipped.
- Coverage runs in CI in the existing Java job, so the requirement scenarios and the measurement are the same run. The uninstrumented run (AC-2) is checked locally at close (see plan, Trade-offs).
- Browser tests stay unmeasured. Component tests carry page coverage, and Playwright keeps proving the real stack.

## Open questions

- None. The user approved the spec, the plan and the floors on 2026-12-23.

## Change log

- 2026-12-23 · Created.
- 2026-12-23 · Spec review: raw-coverage floors instead of after-exclusion ones, UF-10 for load, delay in UF-8, FR-3 covers every ID and command evidence, more page flows in FR-6, AC-9 runs fresh stacks, and AC-11 to AC-13 give the NFRs evidence.
- 2026-12-23 · Approved by the user, floors as proposed.
- 2026-12-23 · Bug fix under NFR-1: T-06's component tests found that the operator page stays on its controls after a 401, shows two server codes untranslated and shows raw browser or parser text for a lost or non-JSON reply. AC-14 was added, and T-11 fixes it test-first.
- 2026-12-24 · FR-3 covers every spec, not only 001 to 004. The matrix now includes spec 005.
