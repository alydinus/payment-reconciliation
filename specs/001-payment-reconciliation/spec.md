# 001 · Payment reconciliation

**Approved** · 2026-12-21 · [Overview](../../README.md) · [Assignment](../../docs/TASK.md)

## Problem and scope

A shopper needs to spend confirmed top-ups even when the shop misses an operator notification. Both a repeated credit and a double spend would make the displayed balance unreliable. The shop must explain where each dollar came from and where it went.

Deliver a reproducible end-to-end demonstration within the assignment’s 8–16 hour target. Include the shop’s payment page, operator notifications, independent reconciliation, order payment, history and handover evidence. Exclude real money, card collection, refunds, chargebacks, fees, multiple currencies, order creation, production identity management and high availability.

## User stories

- As a shopper, I enter an amount on the shop page, start a payment and see when I can spend it.
- As a shopper, I choose an order and see the outcome, including why a payment failed and whether I can retry.
- As an operator, I can withhold a notification, reconcile separately, identify the recovered credit and deliver the late notification safely.
- As the next engineer, I can reproduce a race or interruption and trace the outcome from the operator’s record to the shopper’s balance.

## Functional requirements

| ID | Required behaviour |
|---|---|
| FR-1 | Let the shopper enter a positive USD amount on a shop-owned page, initiate one top-up per intent with automatic confirmation in the normal demo and follow pending, confirmed or failed status. Reject invalid amounts before starting payment. |
| FR-2 | Accept operator notifications. Make an authenticated, matching confirmation spendable immediately upon successful processing, independently of reconciliation. Pending and failed top-ups add nothing. |
| FR-3 | Obtain payment information directly from the operator independently of notifications. Support on-demand and periodic reconciliation, including after downtime. Recover every matching missed confirmation and report unresolved discrepancies. |
| FR-4 | Show each run’s outcome and the IDs, amounts and times of credits it recovered. Distinguish recovery from an already processed confirmation, even after a late delivery. |
| FR-5 | Let the shopper select an unpaid order, pay its full price from the available balance and see success or a specific rejection. Insufficient funds leave it unpaid and retryable. A paid order cannot be charged again. |
| FR-6 | Show available balance, all top-up and order states, payment attempts and a chronologically ordered history of balance changes with signed amounts, times, references and credit source. |
| FR-7 | Provide repeatable sample data and independent controls to confirm or fail a payment, deliver, delay, suppress or repeat its notification and inspect the operator’s own records. |
| FR-8 | Supply run and troubleshooting instructions, significant decisions, checks, limitations, reproducible failure evidence and a file-based history of related agent sessions as required by the assignment. |

## Non-functional requirements

| ID | Constraint |
|---|---|
| NFR-1 | Starting from zero, available cents always equal confirmed credits minus successful payments. Never go negative. Each top-up and order affects the balance at most once, including during races, retries and restarts. |
| NFR-2 | Acknowledged changes survive restart. Interrupted work must be safe to retry. In a healthy local demo, show normal credits within 2 seconds of notification receipt and recover missed confirmations within 60 seconds of restored availability. |
| NFR-3 | Handle quiet periods and bursts with bounded work. Demonstrate 100 distinct confirmations with 20 concurrent senders, then replay them with reconciliation paused. Allow at most three retries per delivery and no exhausted deliveries. Require zero missing or duplicate credits and report latency, errors and retries. |
| NFR-4 | Restrict shoppers to their own data, restrict demonstration and reconciliation controls to the operator, and reject untrusted or mismatched payment data. Keep secrets and personal data out of logs and shared evidence. |

## Acceptance criteria

| ID | Given | When | Then | Covers |
|---|---|---|---|---|
| AC-1 | A zero balance and reconciliation paused | The shopper starts $100.00 and the demo operator automatically confirms it | The page shows pending before confirmation, then confirmed and $100.00 available within 2 seconds. One notification credit exists. | FR-1, FR-2, NFR-2 |
| AC-2 | A fresh account | The shopper submits zero, negative, malformed, over-limit or fractional-cent amounts, then starts a valid payment that fails | Invalid inputs create nothing. The valid attempt shows failed. No credit appears. | FR-1, FR-2 |
| AC-3 | A pending top-up confirmed while the shop is stopped and its notification suppressed | The shop restarts with the operator available | Automatic reconciliation credits it within 60 seconds. The run identifies exactly that recovery with amount and time. | FR-3, FR-4, FR-7, NFR-2 |
| AC-4 | One normally credited payment and one withheld confirmation | An operator runs reconciliation twice and releases the late notification twice | Only the withheld payment appears as recovered in the first run. The second recovers none. Both credits and original sources remain unchanged. | FR-2, FR-3, FR-4, FR-7, NFR-1 |
| AC-5 | A missed confirmation | Simultaneous notifications and overlapping reconciliation requests process it | One credit exists. Only a run that actually credited it can claim recovery. | FR-2, FR-3, FR-4, NFR-1 |
| AC-6 | Exactly $100 available and two different unpaid $80 orders | Two payments start together on the same balance | The first to secure the funds succeeds and the other is rejected for insufficient funds. One order is paid, one unpaid, one debit exists and $20 remains. | FR-5, NFR-1 |
| AC-7 | One affordable unpaid order | Concurrent requests target that order and a successful request is retried after a lost response | Exactly one debit exists. The original outcome is replayable and a new attempt reports already paid. | FR-5, NFR-1, NFR-2 |
| AC-8 | A rejected $80 attempt with $20 remaining | The shopper adds $60 and retries with a new intent | Payment succeeds. History shows both attempts, the $60 credit and one new $80 debit. Signed changes sum to the displayed $0. | FR-5, FR-6, NFR-1 |
| AC-9 | A pending payment and a second shopper | Forged, unknown, wrong-owner, wrong-amount or wrong-currency evidence arrives, or a shopper requests another account or operator controls | No unauthorized data or balance change occurs. The caller receives a rejection or the run records a discrepancy. | FR-2, FR-3, NFR-4 |
| AC-10 | Several pages of operator records with a pending payment on the first | A later page fails, the pending payment confirms and service resumes | The failed run is identifiable. A subsequent run finds all missing confirmations once, including the older payment. | FR-3, FR-4, NFR-1, NFR-2 |
| AC-11 | A quiet shop with reconciliation paused and 100 pending $1 payments | The specified burst and replay run | Exactly 100 notification credits total $100. The recorded results meet NFR-3. | FR-2, NFR-1, NFR-3 |
| AC-12 | A repeated start request and an interruption during crediting | The same intent is retried and confirmation redelivered after restart | One operator payment and one complete credit survive. No partial balance or recovery record exists. Reusing the intent with another amount is rejected. | FR-1, FR-2, FR-3, FR-4, NFR-1, NFR-2 |
| AC-13 | A clean checkout and handover bundle | Another engineer follows the instructions | They reproduce normal, missed, late and concurrent cases, locate diagnostic evidence and match exported files to agents, including failed attempts. | FR-7, FR-8, NFR-4 |
| AC-14 | A confirmed or failed payment | Stale pending or contradictory terminal information arrives | The terminal state remains intact, contradictory outcomes are flagged and the balance stays correct. | FR-2, FR-3, NFR-1 |
| AC-15 | 500 operator records, a missed confirmation on the last page and repeated registration failures for other payments | The operator listing stays healthy during automatic reconciliation | The last-page payment is credited within 60 seconds and unfinished registrations remain retryable. | FR-3, NFR-2 |
| AC-16 | A payment that the operator stored while the shop still awaits the registration reply | Reconciliation reads it | For the first 10 seconds after the top-up started, the run reports no discrepancy for it. After that the run reports registration_pending. Once the registration finishes, the next run credits a confirmed payment. | FR-3, FR-4 |

## Assumptions and open questions

- Use an isolated demonstration operator and preconfigured shopper identities. The operator retains all operations, assigns one payment per shop reference and has immutable final outcomes. Unknown references require investigation.
- USD amounts range from $0.01 to $10,000.00 per top-up. No overdraft or partial payment. Concurrent requests have no guaranteed arrival order.
- The timing and burst targets above are proposed local acceptance thresholds for up to 500 operator records with healthy listing and storage. They are not production guarantees.
- Resolved on 2026-12-21 — the demo scope, amount cap and performance targets were approved. No open product questions remain.

## Change log

- 2026-12-24 · Added AC-16. A run reported a payment as a discrepancy while its registration was still under way.
- 2026-12-21 · Recorded approval of the proposed assumptions. No scope changes.
