# Coverage

How much of the code the tests exercise, how to measure it, and what is deliberately left untested. See [spec 004](../specs/004-test-coverage/spec.md) and the [traceability matrix](TRACEABILITY.md), which maps every requirement to its tests.

## Measure

Java, with a disposable PostgreSQL as in the README's Verify section:

```sh
cd frontend && npm ci && npm run build && cd ..
mvn verify -Pcoverage
```

The combined report is in `acceptance/target/site/jacoco-aggregate/` (`index.html`, `jacoco.xml`, `jacoco.csv`). It merges the unit tests, the operator's contract tests and every service process that the acceptance scenarios start. Each service runs with a JaCoCo agent that reports to a collector in the test JVM (`acceptance/.../Coverage.java`). The harness asks for a dump right before each forced kill, so a crash loses no coverage. Without `-Pcoverage`, nothing is attached and the build behaves exactly as before.

Pages:

```sh
cd frontend && npm run coverage
```

The report is in `frontend/coverage/` and covers every source file of `shop`, `operator` and `shared`, including files no test imports.

Check both against the floors and list anything uncovered that is not excluded:

```sh
node scripts/coverage-check.mjs floor --list-uncovered \
  --java acceptance/target/site/jacoco-aggregate/jacoco.xml \
  --pages frontend/coverage/coverage-summary.json
```

CI runs all of this and fails when a floor is not met, when an uncovered line is not excluded, or when the traceability matrix is out of date.

## Results · 2026-12-24

| | Before spec 004 | Now | Floor |
|---|---:|---:|---:|
| Java lines | not measured (at least 86.4%, then exactly 87.4%) | 93.52% (1024 of 1095) | 93% |
| Java branches | not measured (at least 76.9%, then exactly 79.2%) | 89.26% (432 of 484) | 88% |
| Page lines, all sources | 24.8% | 98.43% (504 of 512) | 98% |
| Java tests | 81 | 204 | |
| Page unit and component tests | 122 | 299 | |

Floors are the measured values rounded down. They only move up: raise `coverage-floor.json` when coverage rises. The Java branch floor stays at 88, because runs differ by a few timing-dependent branches and 89 would leave a margin of one.

## Cost

Measured on the development machine (Windows, PostgreSQL 17 in Docker), `mvn clean verify`:

| Run | Duration |
|---|---:|
| Without `-Pcoverage` (81 tests, before spec 004) | 181 s |
| With `-Pcoverage` (81 tests, before spec 004) | 215 s, +19% |
| With `-Pcoverage` (199 tests) | 206 s |
| Without `-Pcoverage`, random test order (199 tests) | 270 s |

Run times on a shared desktop vary by more than the agent's cost: the instrumented run was the faster of the last two. Page tests with coverage take about 24 s. Both are within NFR-4's limits of +40% and 60 s.

## What is not tested, and why

`coverage-exclusions.json` lists these by class and method. `--list-uncovered` fails on any uncovered line outside them.

| Reason | Where |
|---|---|
| **Graceful shutdown or thread interrupt.** The harness ends services with a forced kill by design (001 plan), and Windows has no graceful signal. Graceful shutdown is not a requirement of 001. | `Reconciler.stop`, `isRunning`, the stopping branch of `reconcile`; `Scan.run` and `remaining` (interrupt); `Registrations.run` and `register` (interrupt); `Pools.close`; `AutoConfirmation.run`; `Delivery.run`; `Database.close` |
| **A failure while a service starts.** The process exits, so the scenario that launched it fails instead of observing the branch. | `Pools.open`, `OperatorApplication.database`, `Database.applySchema` |
| **Unreachable on a supported JDK or container.** HMAC-SHA256 is mandatory; reading an open request's body does not fail. | `Signatures.digest`, `Json.body` |
| **A real outage at a point no fault injection reaches.** A dropped connection during lock, unlock or session work. A real outage makes Spring log ERROR on the failed rollback, which the scenarios' clean-log rule forbids (see `ContractsIT`, operator storage). The trigger-based storage tests cover the reply contract. | `Reconciler.begin` (stopping, session and lock failures), `activeRunId`, `release`, `beginScheduled` (unexpected failure); `Registrations.retryNext`; `PaymentController.health` and `Payments.isAvailable` (503 health); `Database.openSession`, `Database.Session.release` |
| **Retry of a PostgreSQL serialization failure or deadlock.** Nothing can provoke one deterministically. The money rules it protects are proven by the race scenarios (001 AC-5 to AC-7, NFR-1 mixed load). | `Database.transact`, `isRetryable` |
| **A defensive guard** that cannot fire while the wallet row lock is held. | `Wallets.pay` (`a locked wallet changed before its debit`) |
| **Only some operand combinations of a compound check.** Every rejection outcome is tested; the other combinations lead to the same outcome. | `Scan.requireProgress`, `observe`; `Credits.observe`, `apply`; `OperatorClient.send`; `Payments.list`, `decide`; `Registration.isValidFor`; `DemoController.decide`; `Delivery.complete`; `DatabaseUrl.parse`; `ListenAddress.parse`; `Settings.required`, `optional` |
| **Executed, but reported as missed.** JaCoCo places its probe after a call, so a line whose only call throws counts as missed. | `Json.TimestampDeserializer.deserialize` (run by `ConversionTest`), `Reconciler.finish` (run by `RulesIT` "a run that cannot store its outcome") |

Pages: the eight uncovered page lines are the five checks in `catalog.ts` that fail at module load on inconsistent seed data, the operator page's one-line entry module, and the two lines of `route.ts` for a link to the page already shown. Reaching the first five would mean changing the shipped catalog data. `signin.spec.js` covers page changes in a real browser.

## Known limitations found while testing

- `Signatures.verify` throws `NullPointerException` for a null signature instead of returning false. Every caller checks for null first, so no request can reach it. It is recorded rather than changed, because spec 004 changes production code only for live bugs.
- The admin view shows discrepancy times as raw ISO text, while other times are formatted. Neither 001 nor 002 requires a format. The component test pins the current text.
- A real storage outage makes the operator log ERROR lines from Spring's transaction handling (a failed rollback on a dead connection). The service still answers 503 and recovers. The scenarios therefore inject storage faults with triggers instead.
- Bugs fixed by spec 004 (AC-14, test first): the operator page now returns to the sign-in form after a 401, translates `invalid_mode`, `invalid_delivery` and `forbidden`, and shows a translated message instead of raw browser or parser text for a lost or unreadable reply.
