# Handover

## Operations

The [README](../README.md) covers setup and the interactive flow. The shop and operator communicate over HTTP and keep separate databases. Startup applies embedded schemas. The operator persists its payment before sending a signed notification. The shop processes notifications and independent scans through the same credit path.

Use `docker compose ps` for service status and `docker compose logs --tail 100 shop operator` for recent diagnostics. Keep logs local until reviewed. In the shop, sign in as admin and inspect the reconciliation run, its discrepancies and the newest 100 rejected notifications, then compare the operator payment reference, amount and status with the top-up and ledger. A recovered credit retains its reconciliation source when a late webhook arrives. A failed run may have committed earlier credits. Restore connectivity and run reconciliation again. Do not manually edit balances.

For downtime recovery, select manual mode, start a pending top-up, stop the shop, confirm with dropped delivery, and restart the shop. The scheduled scan should recover the credit within 60 seconds on healthy local infrastructure. Inspect the run and ledger. Dropped notifications stay dropped. For the late delivery check, use a separate withheld payment as described in the README.

## Concurrency evidence

For AC-4 the browser checks that an operator can queue late replays and inspect the original recovery. Queue acceptance alone does not prove delivery. The AC-4/AC-5 Go scenario releases the withheld event and queues a second replay, waits for the operator to record both successful deliveries and checks the ledger after delivery.

The real PostgreSQL suite is run with `go test -count=1 -v ./cmd/shop` and RECON_TEST_DATABASE_URL set to an isolated disposable database. Optional Go race instrumentation requires cgo and a compatible C compiler. Run `go test -race -count=1 ./...` with the test database settings in place. The browser suite uses `cd browser; npm ci; npx playwright install chromium; npm run test:compose`.

For AC-6, two independent requests start together against two $80 orders after a $100 credit. One must succeed and the other must report insufficient funds. The wallet must contain $20 with one debit. The wallet row lock serializes the funds check and debit. Without the lock, both requests could observe $100 and approve spending $160.

### Measured evidence

On 2026-12-21 the PowerShell fixture in the README passed the operator tests and all nine shop scenarios against PostgreSQL 17 in Docker. The shop suite took 61.34 seconds, including a deliberate 25-second scan timeout. The AC-6 test reported

```text
50/50 races: one successful debit, one insufficient-funds rejection, 2000 cents remaining
```

For AC-11, 20 clients delivered 100 signed $1 confirmations with automatic reconciliation disabled. Replaying the batch left 100 credits and $100. These are local measurements, not production capacity estimates.

| Batch | Median | p95 | Maximum | Errors / retries / exhausted |
|---|---:|---:|---:|---:|
| Initial | 73.94 ms | 282.53 ms | 376.61 ms | 0 / 0 / 0 |
| Replay | 8.36 ms | 11.11 ms | 13.00 ms | 0 / 0 / 0 |

The 500-record scan recovered the last credit in 2.15 seconds while unrelated registrations timed out. A separate blocked-row test forced a deadline, verified the failed run remained visible and checked the saved cursor and subsequent full scan. The browser suite also stopped the shop, dropped a confirmation, restarted the shop and verified the recovery appeared in the operator view.

## Decisions and limitations

See the [plan](../specs/001-payment-reconciliation/plan.md) for transaction boundaries and recovery. Integer cents avoid rounding. Unique ledger references prevent duplicate effects. Full scans recover older pending records, at a cost that increases with operator history. The demo uses seeded identities, a single PostgreSQL host and local HTTP. It excludes real payments, production identity, refunds and high availability.

## Session exports

Check the exporter with `python -B -m unittest discover -s scripts -p "*_test.py"`. These synthetic AC-13 checks cover filtering, masking and linking each tool response to its call.

Use Python 3.8 or newer to export explicitly selected Codex JSONL files offline. Supply the main session and each related child with its role. Use a new output directory outside the repository for the first pass.

```sh
python scripts/export_sessions.py --root ROOT.jsonl --child implementer=CHILD.jsonl --output REVIEW_DIR
```

Repeat `--child ROLE=FILE` for each session, including failed attempts. The exporter checks parent relationships and begins the main session at the user prompt containing “Now read README.md”. Use `--start` to supply a different exact marker if needed. Related child records before that timestamp are excluded. Each output file has a role entry in manifest.json. No raw session files are copied.

**Review every exported line before sharing.** Pattern-based masking cannot guarantee removal of personal information, secrets, paths or sensitive tool output. Remove or mask remaining sensitive content while retaining event order. Check the manifest against the actual agent runs and record missing or unavailable exports and reasons. Copy only reviewed exports into the handover bundle. Never commit raw histories.
