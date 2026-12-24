# Handover

## Operations

The [README](../README.md) covers setup and the interactive flow. The shop and operator communicate over HTTP and keep separate databases. Startup applies the packaged schemas. The operator persists its payment before sending a signed notification. The shop processes notifications and independent scans through the same credit path.

Use `docker compose ps` for service status and `docker compose logs --tail 100 shop operator` for recent diagnostics. Keep logs local until reviewed. In the shop, sign in as admin and inspect the reconciliation run, its discrepancies and the newest 100 rejected notifications, then compare the operator payment reference, amount and status with the top-up and ledger. A recovered credit retains its reconciliation source when a late webhook arrives. A failed run may have committed earlier credits. Restore connectivity and run reconciliation again. Do not manually edit balances.

For downtime recovery, select manual mode, start a pending top-up, stop the shop, confirm with dropped delivery, and restart the shop. The scheduled scan should recover the credit within 60 seconds on healthy local infrastructure. Inspect the run and ledger. Dropped notifications stay dropped. For the late delivery check, use a separate withheld payment as described in the README.

## Concurrency evidence

For AC-4 the browser checks that an operator can queue late replays and inspect the original recovery. Queue acceptance alone does not prove delivery. The AC-4/AC-5 scenario releases the withheld event and queues a second replay, waits for the operator to record both successful deliveries and checks the ledger after delivery.

The README describes how to run every suite. To run one scenario class, or one scenario, use for example

```sh
mvn verify -pl acceptance -am -Dit.test=AcceptanceIT
mvn verify -pl acceptance -am -Dit.test=AcceptanceIT#orderRaces
```

Each scenario starts the packaged jars as separate processes with databases of its own, so a killed service is a real crash. A scenario also fails if either service logs an unexpected error, and then prints that log. Results are in `acceptance/target/failsafe-reports`.

For AC-6, two independent requests start together against two $80 orders after a $100 credit. One must succeed and the other must report insufficient funds. The wallet must contain $20 with one debit. The wallet row lock serializes the funds check and debit. Without the lock, both requests could observe $100 and approve spending $160.

### Evidence

All of this ran on 2026-12-21, from a clean clone of the branch unless noted.

| Suite | Result |
|---|---|
| Java tests on Linux with 4 CPUs, PostgreSQL 17 | 81 passed, none skipped, 6 min 39 s. This followed the steps of the GitHub Actions job. |
| Java tests on Windows, working copy | 81 passed, none skipped, 3 min 44 s |
| Page type check, build and unit tests | Passed, 24 unit tests |
| Browser tests against the Compose stack | 8 passed |
| Exporter tests | 2 passed (9 on 2026-12-24, with the Claude Code export) |
| `setup.sh` and `setup.ps1` | Every service healthy |

The AC-6 test reported

```text
50/50 races: one successful debit, one insufficient-funds rejection, 2000 cents remaining
```

For AC-11, 20 clients delivered 100 signed $1 confirmations with automatic reconciliation disabled. Replaying the batch left 100 credits and $100. These are local measurements with three other scenarios running alongside, not production capacity estimates.

| Batch, Linux run | Median | p95 | Maximum | Errors / retries / exhausted |
|---|---:|---:|---:|---:|
| Initial | 323.15 ms | 992.67 ms | 1196.93 ms | 0 / 0 / 0 |
| Replay | 57.94 ms | 85.90 ms | 88.23 ms | 0 / 0 / 0 |

The Go version measured 282.53 ms and 11.11 ms at p95 with less running alongside, so the figures are not a direct comparison. A freshly started JVM is slower until it has compiled the busy code.

The 500-record scan took 3.25 seconds of its 25-second budget while unrelated registrations timed out, and the last credit appeared 6.06 seconds after the shop was launched. After a kill, automatic recovery took 3.88 seconds. A separate blocked-row test forced a deadline, verified the failed run remained visible and checked the saved cursor and subsequent full scan. The browser suite also stopped the shop, dropped a confirmation, restarted the shop and verified the recovery appeared in the operator view.

## Moving from the Go version

The services were first written in Go, up to commit e15aed0. Requirements, endpoints, setting names and database schemas did not change.

### Existing databases

Both schemas are the same files as before, so there is no migration. To upgrade, run the setup script again and keep the volume. The same is true in the other direction.

- `UpgradeIT` restores databases that the real Go services left behind when they were killed during a scan and during a delivery. The Java services finish both, register a top-up that the operator had never seen, keep every old ledger entry, replay old idempotency keys with their old results and leave the schema untouched. It also checks that a new database has exactly the old structure.
- A rehearsal with the full Compose stacks went from Go to Java and back to Go on one disposable volume. Each version recovered the payment that the previous one had missed, and the wallet always equaled the ledger.

Shop sessions survive in both directions, because the signing secret and cookie format are the same. Operator sessions end with every restart, as before. Take a backup before upgrading data that matters.

### Differences

Both versions received the same 206 requests, valid and invalid, and 188 replies matched in status, body, content type and cookie. The other 18 differ only as the first two rows describe.

| Area | Go | Java |
|---|---|---|
| Unknown path or method | 404 or 405 with a plain-text body | Same status with `{"error":"not_found"}` or `{"error":"method_not_allowed"}` |
| Session cookies | `Expires` at sign-in, `Max-Age=0` at sign-out | Both attributes each time, with the same lifetime |
| Page files | `/web/app.js`, `/web/style.css`, everything inline on `/demo` | Built files with hashed names under `/web/assets/` and `/demo/assets/` |
| Startup | Well under a second | About three to five seconds |
| Restart with queued notifications | Retries usually reach the shop | The retries can run out while the shop is still starting. The startup scan then recovers the credit, so its source is reconciliation instead of notification. |
| Time limits | Any duration | Statement limits are rounded up to whole seconds. A scan can end up to a second after its 25-second budget. |
| Slow responses | Cut off after 8 seconds | No equivalent setting. Waiting for a connection is limited to 3 seconds and the statements of a request to 5. |
| DATABASE_URL | URL or `key=value` form | URL form only, as in `compose.yaml` |
| Invalid UTF-8 in JSON | Replaced | Rejected with 400 |
| Setup scripts | Return once containers start | Return once the services are healthy |

### Tests

Every Go scenario has a counterpart with the same IDs in its name. The rewrite left `browser/flows.spec.js` and the exporter tests unchanged.

| Go test | Java test |
|---|---|
| `TestPostgreSQLAcceptance/AC-1_AC-2_top_up_lifecycle` | `AcceptanceIT` AC-1 AC-2 top-up lifecycle |
| `…/AC-3_restart_recovery` | `AcceptanceIT` AC-3 restart recovery |
| `…/AC-4_AC-5_deduplication` | `AcceptanceIT` AC-4 AC-5 deduplication |
| `…/AC-6_AC-7_AC-8_order_races` | `AcceptanceIT` AC-6 AC-7 AC-8 order races |
| `…/AC-9_AC-14_untrusted_and_stale_evidence` | `AcceptanceIT` AC-9 AC-14 untrusted and stale evidence |
| `…/AC-10_failed_page` | `AcceptanceIT` AC-10 failed page |
| `…/AC-11_burst_and_replay` | `AcceptanceIT` AC-11 burst and replay |
| `…/AC-12_commit_boundaries` | `AcceptanceIT` AC-12 commit boundaries |
| `…/AC-15_registration_isolation` | `AcceptanceIT` AC-15 registration isolation |
| `TestPostgreSQLRules/FR-1_FR-5_payment_intents` | `RulesIT` FR-1 FR-5 payment intents |
| `…/NFR-1_credits_race_debit` | `RulesIT` NFR-1 credits race debit |
| `…/NFR-1_append_only_ledger` | `RulesIT` NFR-1 append-only ledger |
| `…/NFR-4_sessions_and_origins` | `RulesIT` NFR-4 sessions and origins |
| `…/FR-2_deferred_and_contradictory_webhooks` | `RulesIT` FR-2 deferred and contradictory webhooks |
| `…/FR-4_run_reporting` | `RulesIT` FR-4 run reporting |
| `…/FR-4_bounded_run_list` | `RulesIT` FR-4 bounded run list |
| `…/FR-3_scan_cursors` | `RulesIT` FR-3 scan cursors |
| `…/NFR-2_interrupted_run` | `RulesIT` NFR-2 interrupted run |
| `…/FR-3_periodic_scan` | `RulesIT` FR-3 periodic scan |
| `TestShopChildProcess`, a helper | `ServiceProcess` |
| `TestAuthentication` | `AuthenticationTest`, five AC-9 tests |
| `TestOperatorContract`, main body | `OperatorContractTest` FR-7 stored mode, AC-12 registration replays, AC-10 paging, AC-3 AC-4 AC-14 withheld, dropped and replayed notifications |
| `TestOperatorContract/AC-11 expired leases…` | `OperatorContractTest` AC-11 expired leases consume the delivery budget |
| `TestOperatorContract`, three retry cases | `OperatorContractTest` NFR-3, the same three cases |

New tests are `UpgradeIT`, `ConcurrencyIT` (NFR-1 mixed load), `PagesIT`, `OperatorContractTest` NFR-3 parallel workers, `JsonTest`, `SettingsTest` and the unit tests in `frontend`.

### What is no longer checked

The Go suite ran with a race detector, which reports unsynchronized memory access even when the result happens to be right. **Java has no equivalent, and nothing here replaces it completely.** `ConcurrencyIT` mixes 24 parallel clients that top up, pay, replay notifications and start scans, then checks the balance, the ledger, the orders and that no two runs overlapped. The operator test has 16 workers compete for 200 deliveries. These find races only if they change a result during the test. Money rules do not depend on memory: row locks, unique constraints and checks in PostgreSQL enforce them. The services share little mutable state in memory, mainly the scan gate, the connection pools and the background threads. Review changes to those by hand.

## Decisions and limitations

See the [plan](../specs/001-payment-reconciliation/plan.md) for transaction boundaries and recovery. The plan also explains the choice of stack. Integer cents avoid rounding. Unique ledger references prevent duplicate effects. Full scans recover older pending records, at a cost that increases with operator history. The demo uses seeded identities, a single PostgreSQL host and local HTTP. It excludes real payments, production identity, refunds and high availability.

## Session exports

Check the exporter with `python -B -m unittest discover -s scripts -p "*_test.py"`. These synthetic AC-13 checks cover filtering, masking and linking each tool response to its call.

Use Python 3.8 or newer to export explicitly selected Codex and Claude Code JSONL files offline. Use a new output directory outside the repository for the first pass.

```sh
python scripts/export_sessions.py --root CODEX_MAIN.jsonl --child implementer=CODEX_CHILD.jsonl --claude CLAUDE_MAIN.jsonl --mask "A Name" --hide "REGEX" --output REVIEW_DIR
```

- **Codex:** supply the main session and repeat `--child ROLE=FILE` for each related child, including failed attempts. The exporter checks parent relationships and begins the main session at the user prompt containing “Now read README.md”. Use `--start` to supply a different marker, or `--start ""` to begin at the first prompt. Child records before that time are excluded.
- **Claude Code:** repeat `--claude FILE` for each main session. Its subagents are read from the folder of the same name next to it. Copy a session that is still running before you export it.
- **Personal data:** `--mask` replaces a whole word or phrase, ignoring case. Pass other forms of a name separately. `--hide` replaces the whole text of every event that matches before or after masking, for example a listing of a home folder. The event keeps its place.

What the export contains:

- **`manifest.json`:** the tool, role, task, main session, time range and event counts of each file. `continues` names the earlier file of a resumed agent.
- **Events:** they keep the order of the original file. A tool result has the same `call` as its request. Paths inside the repository start with `[project]`.
- **`source` in Claude Code files:** who wrote a user message: `human`, `orchestrator`, `agent`, `summary` (a recap after the context filled up) or `tool`.
- **Left out and counted in the manifest:** model reasoning, images, instructions that the tool adds, and copies of earlier prompts at the start of a subagent file. Settings that Claude Code records as attachments are left out without a count.
- **Incomplete in the source:** an output too long for the agent's context keeps only the preview that the agent saw. The manifest counts these for Claude Code. Codex shortens long outputs itself, without a count, and encrypts the tasks it sends between agents, so they appear as `[encrypted by Codex]`.

No raw session files are copied.

**Review every exported line before sharing.** Pattern-based masking cannot guarantee removal of personal information, secrets, paths or sensitive tool output. Remove or mask remaining sensitive content while retaining event order. Check the manifest against the actual agent runs and record missing or unavailable exports and reasons. Copy only reviewed exports into the handover bundle. Never commit raw histories.
