# 001 · Implementation plan

**Approved** · 2026-12-21 · [Requirements](spec.md) · [Source](../../docs/TASK.md)

## Architecture and decisions

Build two Spring Boot services, a shop and a mock operator, from one Maven project. Run both and PostgreSQL with Docker Compose. Write the pages in React and TypeScript, build them with Vite and package each into the jar of the service that serves it. The shop also runs a background reconciliation loop. A separate operator stays available when the shop stops. Give each process a separate database and credentials on the same PostgreSQL instance. Exchange data only over HTTP.

This keeps the restart scenario realistic. A separate web server for the pages, a message broker and a separate worker deployment add setup without improving this demo. Keep the money-changing path synchronous so a successful webhook response means the shopper can spend the credit. Prefer a locked wallet row over distributed locks. The trade-off is serial spending per shopper. Full operator scans trade throughput for reliable discovery of older status changes. Revisit incremental change feeds with overlap and periodic audits before scaling.

### Stack decisions

| Choice | Reason |
|---|---|
| Java 25, Spring Boot 4.2 | The current long-term Java release and a supported Spring Boot line. Checked 2026-12-21. |
| Maven modules `common`, `operator`, `shop` and `acceptance` | The services stay separate deployables. `common` holds only what both need. `acceptance` runs the packaged jars as processes, so a kill is a real crash. |
| `JdbcClient` and SQL with explicit transactions, no ORM | Lock order, `SKIP LOCKED`, conditional updates and transaction boundaries are the subject of this demo and must stay visible. |
| `schema.sql` applied on startup, unchanged from the Go version | Databases of the Go version need no migration, and a rollback stays possible. A migration tool would add a baseline step for one unchanged schema. Introduce one with the first schema change. |
| Virtual threads, separate connection pools | One thread per request or loop stays readable. The shop's pools are 20 for requests, 2 for registrations and 1 for the coordinator, so none can starve another. |
| Own session check, no Spring Security | Three seeded demo identities with a fixed contract for cookies, origins and error codes. |
| Request bodies read and parsed explicitly | Size limits, unknown fields and wrong types must be rejected with the documented error codes. Spring's defaults convert or ignore some of them. |
| React without a state or UI library, Vite 6 | Two small pages. Vite 6 also runs on older Node.js 22 releases. |

## Interfaces and trust boundaries

All JSON uses integer cents, USD, UUID references and UTC timestamps. Parse decimal input as text in the browser with at most two fractional digits and enforce 1–1,000,000 cents on the server. Reject invalid types, unknown fields and oversized bodies. Derive identity from a seeded demo session, never from a supplied wallet ID. Use separate shopper and operator credentials, HttpOnly SameSite cookies and same-origin checks on mutations. Bind demo ports to localhost. Supply placeholder settings in `.env.example` and generate disposable test credentials at setup. Never log secrets, signatures, cookies or raw payloads.

| Shop endpoint | Contract |
|---|---|
| GET / | Shop form, current balance, top-ups, orders, payment results and signed ledger. Poll the account every second while a payment is pending and refresh after actions. |
| POST /logout | Clear the session cookie and return 204. |
| GET /api/account | One consistent read snapshot returns username, balanceCents, topUps, orders, attempts and entries newest first. Include references, timestamps, states, credit source and recovered run ID where applicable. |
| POST /api/top-ups | Idempotency-Key UUID and amountCents. Return 201 with shop reference and pending state, 200 on replay or 202 if operator registration is uncertain. |
| POST /api/orders/{id}/pay | Idempotency-Key UUID. Load price from the owned order. Return 200 paid or 409 insufficient_funds / already_paid. Replay the stored outcome for that key. |
| POST /webhooks/operator | Verify HMAC-SHA256 over timestamp, a dot and raw body using a shared test key, constant-time comparison and a five-minute freshness window. Return 204 only after durable handling, including duplicates. |
| POST /api/reconciliations and GET /api/reconciliations/{id} | Operator only. Start a run, return 202 with ID or 409 run_busy with an optional active ID when visible. Show status, counts, recovered references, amounts, times and discrepancy codes. List runs via GET /api/reconciliations, limited to the latest 20, the latest 20 not cleanly completed and the latest 50 that recovered credits, with totalRuns and the newest 100 rejected notifications in notificationIssues. |

Return 400 for invalid input, 401/403 for invalid authentication or role, 404 for absent or unowned orders, 409 for key conflicts or inconsistent evidence, and 503 for transient storage errors. Persist browser intent keys across network retries. Generate a new key for a deliberate new action.

**Operator contract.** Authenticate service requests with a separate bearer credential. PUT /payments/{shopRef} creates or returns one payment for immutable shopRef, shopperRef, amountCents and currency. A conflicting replay returns 409. GET /payments?after={sequence}&limit=50 lists all states in increasing immutable creation sequence with next cursor and a fixed upper bound captured on page one. Carry that bound through the run. Each record adds paymentId, status and updatedAt. Notifications carry eventId plus the same record. Deduplicate by payment identity even if event IDs differ.

Show pending on submission. By default the mock automatically confirms two seconds after creation and immediately sends the notification. The visibility target starts at notification receipt. For deterministic browser tests, hold a payment in manual mode until pending is visible and test automatic confirmation independently. A separate operator login on the mock /demo page selects manual mode before creating payments for failure and recovery cases.

Provide operator-only demo controls to inspect records, finalize pending payments as confirmed or failed and choose immediate, withheld or dropped delivery. Persist state before sending. Withheld events can be released or replayed with a fresh signature. Retry network failures and 5xx three times with bounded exponential backoff and jitter. Dropped notifications stay dropped. Reconciliation covers crashes between commit and send. No real payment credentials.

## Durable data and invariants

Use bigint cents, foreign keys, checked enums, unique constraints and timestamped records. The demo seed supplies two shoppers with empty wallets and two distinct $80 orders for the first. Create the $100 through a real demo top-up.

| Table | Key fields and constraints |
|---|---|
| wallets | shopper_id primary key, balance_cents >= 0 |
| top_ups | id, shopper_id, intent_key, amount_cents, currency, unique nullable operator_id, registration state, status, created_at, finalized_at. Unique shopper and intent pair. |
| orders | id, shopper_id, positive price_cents, unpaid or paid, paid_at |
| attempts | id, shopper_id, intent_key, order_id, outcome, created_at. Unique shopper and intent pair. |
| entries | id, shopper_id, signed delta_cents, top_up_id or order_id, source, run_id, created_at. Exactly one reference, each individually unique. Positive top-up or negative order amount. Only recovery credits have a run ID. |
| runs and discrepancies | Run ID, start/end, state, scanned count and error code. Issues carry optional run ID, payment reference, time and reason. Derive recovered rows from entries by run ID. |
| operator payments | sequence, unique payment_id and shop_ref, shopper_ref, amount_cents, currency, status, timestamps and delivery mode. Persist withheld events and outstanding retries. |

**Start.** Insert the pending intent before calling the operator. On key conflict compare amount and return the existing resource or reject reuse. Register by stable shop reference outside the transaction. Persist the returned binding under lock. Retry incomplete registrations on startup and each sweep. If confirmation arrives before binding, defer with 503 and revisit via reconciliation. Never bind using unsolicited evidence.

**Credit.** Notifications and scans call one handler. In a transaction lock the top-up, validate operator ID, reference, owner, currency and amount, then check status. Ignore identical or stale pending observations. Record contradictions or mismatches without changing money. Failed is terminal with no ledger effect. For a new confirmation lock the wallet, insert the unique credit with its winning source, increment the wallet and mark confirmed in the same commit. Roll back every effect on error. Reject UPDATE, DELETE and TRUNCATE on entries with an append-only trigger. The demo database owner is trusted. Use a consistent snapshot for account reads and check wallet totals against entries in tests.

**Spend.** In one READ COMMITTED transaction lock the authenticated wallet first, check prior attempt by key and reject mismatched reuse. Lock the owned order and check paid state and funds against the locked balance. Commit business rejections as attempts without debits. Otherwise decrement with a sufficient-funds predicate, require one updated row, insert the unique debit, mark paid and store success before commit. No external I/O inside money transactions. Credit never locks orders and spend never locks top-ups. Retry deadlock or serialization aborts at most three times with jitter. Resolve ambiguous commits by replaying the same key.

## Recovery and operation

- At startup and every 30 seconds, use the same coordinator as manual reconciliation. Hold a PostgreSQL advisory lock on a dedicated connection for one run. Under that lock mark abandoned running records interrupted. Stop on lock connection loss and use that connection for run writes. Release it reliably on completion.
- Retry registrations independently with two workers, separate connection limits and a fair next-attempt queue with capped backoff. Start each full pass from the beginning. Persist the upper bound and cursor after each fully processed page. On timeout or page error, resume the unfinished pass next run, then start a fresh pass in that run if time permits. Attribute credits to the run that commits them. Process each record in a short independent transaction. A bad record becomes a discrepancy and does not hide later records. End as completed, completed_with_issues or failed. Retain earlier committed credits even if a page fails. A payment whose registration reply the shop still awaits is not a discrepancy for the first 10 seconds. After that the run reports it as registration_pending. Repeated cursors, timeouts or unavailable pages fail visibly and preserve progress. Reset an invalid cursor to page one.
- Bound HTTP timeouts, request sizes, operator delivery workers and database pools. Start with 20 shop connections plus one dedicated coordinator connection, eight delivery workers and a two-second outbound timeout. Limit retries and return retryable overload errors. Use a 25-second scan budget per run. Measure a complete 500-record pass within that budget on healthy local infrastructure. Report scan duration, failures, duplicates and recovered counts with correlation IDs.
- For diagnosis, check operator state by shop reference, shop registration and terminal state, run issues, then ledger source and wallet total. Replay delivery or run reconciliation after restoring connectivity. Never manually adjust the balance to hide a mismatch.

## Verification matrix

Use isolated fixtures, real PostgreSQL and both HTTP services for all integration, race and restart checks. Use deterministic test controls to pause the scheduler or delivery. Avoid timing-only race tests. Exercise real browser flows with a small Playwright suite. Unit-test amount parsing, signature validation and state transitions.

| Criteria | Planned evidence |
|---|---|
| AC-1, AC-2 | Browser form validation, pending to confirmed with scheduler disabled, timed DOM update, failure and direct API invalid-input cases. |
| AC-3, AC-4 | Stop only the shop, confirm and drop delivery, restart and time recovery. Separately withhold, reconcile twice, replay twice and inspect run details and ledger. |
| AC-5 | Release duplicate HTTP deliveries and manual scans at a barrier. Hold the coordinator lock before publishing the run row and verify 409 run_busy without an ID. Check one credit and consistency between winning source and all run reports. |
| AC-6 | Repeat 50 times with fresh order pairs, restoring the opening balance to $100 through a new credit before each race. Release two independent HTTP clients together against different orders. Assert the pair of results, both order states, attempts, single debit and $20 in storage and UI. Allow either winner. |
| AC-7, AC-8 | Race on one order, discard a successful response and retry. In the insufficient-funds case add $60 and retry with a new key. Compare history and wallet totals. |
| AC-9, AC-14 | Send invalid and expired signatures, signed mismatches, unknown IDs, unauthorized requests and reordered states through both observation paths where applicable. Inspect discrepancies and unchanged money. |
| AC-10 | Seed over 100 records, fail page two and change an early pending record. Verify partial results, visible failure and full recovery on the next scan. |
| AC-11 | Pause scans and run a 20-client burst and replay after idle. Verify 100 notification credits, no recoveries and successful delivery within four attempts each. Report p50/p95/max latency, retries, errors and exact final credit count and sum. |
| AC-12 | Interrupt after operator creation before binding, before credit commit and after commit before acknowledgement. Restart, retry and verify unique records, correct run linkage and key conflict handling. |
| AC-13 | Rehearse the README on clean volumes. Review sample output, failure diagnosis and the session manifest against the assignment. |
| AC-15 | Keep 20 unrelated registrations timing out during a 500-record scan. Time last-page recovery and inspect queued retries. Separately force a scan deadline and verify resumption followed by a fresh pass. |
| AC-16 | Lose the registration reply, reconcile while the top-up is young and again once it is overdue, then let the registration finish and reconcile. |

## Handover and limits

Document prerequisites, setup, migrations, seed, demo credentials setup, normal and missed flows, test commands, reset, diagnosis and limitations in the README. Include a reproducible AC-6 transcript with actual results and explain how an unlocked balance check could approve both orders. Record measured results only after execution.

Preserve related sessions from planning onward. At handover provide a separate sanitized file export for each available session, with a manifest mapping files to roles, including failed approaches, prompts, replies, tool calls and results in order. Review for secrets and personal data before sharing. Record export gaps explicitly. Keep raw histories outside the repository.

The exporter reads Codex and Claude Code records. For Claude Code, take a main session with all of its subagents, keep file order, and label each message with its source, so a person's request differs from text that the tool or another agent wrote. Leave out model reasoning and injected instructions, and count what was left out in the manifest. Mask secrets, personal data and absolute paths, but keep paths inside the project so a reader can see which files changed.

No production deployment is proposed. The operator, authentication, small dataset and single database host are demo assumptions. The original stack, thresholds and scope were approved on 2026-12-21. The user replaced the stack the same day.

## Change log

- 2026-12-24 · A scan that ran between the operator storing a payment and the shop storing its ID reported a false registration_pending discrepancy. Report it only when the top-up is older than 10 seconds: the first registration call normally ends within that time, and a later run credits the payment. Under heavy overload a report is still possible and harmless.
- 2026-12-24 · Extend the session export (FR-8, AC-13) to Claude Code, which wrote most of the project. Keep project paths readable and name the tool, role and task of every file in the manifest. No scope change.
- 2026-12-21 · Rewrite both services from Go to Java with Spring Boot and both pages to React with TypeScript, at the user's request. Requirements, endpoints, settings and schemas stay the same. The [handover](../../docs/HANDOVER.md#moving-from-the-go-version) maps every Go test to its replacement and lists the differences.
- 2026-12-21 · Add sign-out, current top-up feedback, the missing amount on insufficient funds and focus that survives refreshes. Shorten displayed IDs while keeping the full value for hover and copying. The operator page reports the stored mode and preselects valid actions.
- 2026-12-21 · Bound the run list. It gained 2,880 runs a day and the operator page fetched all of them every second. Older runs remain available by ID. Show tables as cards on narrow screens so the Pay button stays visible.
- 2026-12-21 · Show rejected and contradictory notifications to the operator beside the runs. They were stored without a run ID, so no run displayed them as AC-14 requires.
- 2026-12-21 · The shop sends the displayed identity in X-Shop-User and rejects a mismatch with the authenticated cookie. Check two tabs in one context. Keep malformed identifiers out of discrepancy text so a bad record cannot abort a scan. If cancellation closes the coordinator connection, finalize only the still-running failed attempt using a bounded independent update. Test timeout and resume under a blocked row lock.
- 2026-12-21 · Use a database trigger for append-only enforcement, browser decimal parsing with server-side integer validation, and repeat the race on one wallet with new order pairs. These choices keep the demo reproducible with the database owner account.
- 2026-12-21 · Reserve webhook attempts when leasing jobs so a lost completion update cannot cause a fifth send. Preserve browser intent keys through session changes. Check dropped responses followed by reauthentication. Test visibility of pending payments in manual mode and time the automatic flow separately.
