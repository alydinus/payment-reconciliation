# Traceability

Every flow of the assignment and every requirement and acceptance criterion of specs 001 to 005, with the evidence that proves it. `node scripts/coverage-check.mjs trace` checks that every ID is here and that every test title still exists in its file. CI runs it.

Levels: `unit` (no database or browser), `component` (React under jsdom with a fake network), `service` (both packaged services and PostgreSQL), `browser` (Playwright against the Compose stack), `docs` (a passage of a document), `command` (a command to run, with a file it relies on). A row that says *via* proves the ID through a criterion that lists it in its Covers column, and repeats that criterion's tests.


## 001 · Payment reconciliation

| ID | Level | File | Evidence |
|---|---|---|---|
| 001 FR-1 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | FR-1 FR-2 FR-4 NFR-4 004 FR-4 the shop rejects malformed requests and notifications |
| 001 FR-1 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-1 FR-5 payment intents |
| 001 FR-1 | unit | common/src/test/java/reconciliation/common/ErrorHandlerTest.java | 001 FR-1 a rejected request keeps its status and code |
| 001 FR-1 | unit | common/src/test/java/reconciliation/common/JsonTest.java | FR-1 known fields are read, whatever their case |
| 001 FR-1 | unit | common/src/test/java/reconciliation/common/JsonTest.java | FR-1 anything else is rejected instead of converted |
| 001 FR-1 | unit | frontend/shop/src/format.test.ts | FR-1 \| feedback names the amount and the state |
| 001 FR-1 | unit | scripts/coverage-check.test.mjs | FR-1 a rule holds |
| 001 FR-1 | unit | shop/src/test/java/reconciliation/shop/ReferencesTest.java | 001 FR-1 a UUID is accepted in lower and upper case |
| 001 FR-1 | unit | shop/src/test/java/reconciliation/shop/ReferencesTest.java | 001 FR-1 anything that is not exactly a UUID is rejected |
| 001 FR-1 | unit | shop/src/test/java/reconciliation/shop/ReferencesTest.java | 001 FR-1 a missing identifier is not a UUID |
| 001 FR-1 | unit | shop/src/test/java/reconciliation/shop/ReferencesTest.java | 001 FR-1 a UUID is kept as it is |
| 001 FR-2 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | FR-1 FR-2 FR-4 NFR-4 004 FR-4 the shop rejects malformed requests and notifications |
| 001 FR-2 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-2 deferred and contradictory webhooks |
| 001 FR-2 | unit | common/src/test/java/reconciliation/common/ConversionTest.java | FR-2 FR-3 anything but an RFC 3339 timestamp is rejected, not guessed |
| 001 FR-2 | unit | common/src/test/java/reconciliation/common/SignaturesTest.java | 001 FR-2 a signature is lower-case hex HMAC-SHA256 and verifies |
| 001 FR-2 | unit | common/src/test/java/reconciliation/common/SignaturesTest.java | 001 FR-2 the signature matches the published HMAC-SHA256 test vector |
| 001 FR-2 | unit | common/src/test/java/reconciliation/common/SignaturesTest.java | 001 FR-2 parts are signed as one concatenated message |
| 001 FR-2 | unit | common/src/test/java/reconciliation/common/SignaturesTest.java | 001 FR-2 a signature made with another key is rejected |
| 001 FR-2 | unit | common/src/test/java/reconciliation/common/SignaturesTest.java | 001 FR-2 a signature over another body is rejected |
| 001 FR-2 | unit | common/src/test/java/reconciliation/common/SignaturesTest.java | 001 FR-2 a malformed signature is rejected without an error |
| 001 FR-2 | unit | common/src/test/java/reconciliation/common/SignaturesTest.java | 001 FR-2 a truncated valid signature is rejected |
| 001 FR-2 | unit | common/src/test/java/reconciliation/common/SignaturesTest.java | 001 FR-2 the webhook signature covers the timestamp, a dot and the raw body |
| 001 FR-2 | unit | shop/src/test/java/reconciliation/shop/RequestGuardTest.java | 001 FR-2 the operator's webhook is not subject to the browser origin check |
| 001 FR-2 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 FR-2 a session signature is never valid as a webhook signature |
| 001 FR-3 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 scan cursors |
| 001 FR-3 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 periodic scan |
| 001 FR-3 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 FR-4 004 FR-4 a malformed operator record is reported and the scan goes on |
| 001 FR-3 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 NFR-1 004 FR-4 a record outside its page's bounds stops the scan without a credit |
| 001 FR-3 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 NFR-2 004 FR-4 a scheduled run that cannot start does not stop later scheduled runs |
| 001 FR-3 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 FR-4 AC-16 a scan reports an unfinished registration only once it is overdue |
| 001 FR-3 | unit | common/src/test/java/reconciliation/common/ConversionTest.java | FR-3 an operator timestamp with any offset is read as the same instant |
| 001 FR-3 | unit | common/src/test/java/reconciliation/common/ConversionTest.java | FR-2 FR-3 anything but an RFC 3339 timestamp is rejected, not guessed |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a matching registration reply gives the operator's payment ID |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 the other shopper is registered under its own identity |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a registration reply for another top-up is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a registration reply for another owner is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a registration reply with another amount is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a registration reply in another currency is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a registration reply without a valid payment ID is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a registration reply with missing fields is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a registration reply that is not the expected JSON is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a rejected registration carries the operator's status |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a redirect is not followed and counts as a rejection |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a reply larger than the limit is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 an unreachable operator gives no status |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a scan page is read with its cursor and bounds |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a scan page without payments is accepted |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a scan page whose payments is not a list is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a malformed scan page is rejected |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a rejected scan request carries the operator's status |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/OperatorClientTest.java | 001 FR-3 a scan request that outlives its time limit fails |
| 001 FR-3 | unit | shop/src/test/java/reconciliation/shop/ReferencesTest.java | 001 FR-3 each seeded shopper has its own operator identity |
| 001 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | FR-1 FR-2 FR-4 NFR-4 004 FR-4 the shop rejects malformed requests and notifications |
| 001 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-4 run reporting |
| 001 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-4 bounded run list |
| 001 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 FR-4 004 FR-4 a malformed operator record is reported and the scan goes on |
| 001 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 FR-4 AC-16 a scan reports an unfinished registration only once it is overdue |
| 001 FR-4 | component | frontend/shop/src/RunsView.test.tsx | admin reconciliation view (UF-3, UF-4, 001 FR-4) |
| 001 FR-4 | component | frontend/shop/src/RunsView.test.tsx | 001 FR-4 \| discrepancies and rejected notifications are shown with their reasons |
| 001 FR-4 | component | frontend/shop/src/RunsView.test.tsx | 001 FR-4 \| a failed run shows its error, and older runs are summarised in a note |
| 001 FR-5 | service | acceptance/src/test/java/reconciliation/acceptance/PagesIT.java | FR-5 FR-7 both pages arrive with everything they refer to |
| 001 FR-5 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-1 FR-5 payment intents |
| 001 FR-5 | browser | browser/flows.spec.js | FR-5 and FR-6 \| a phone shows every table without sideways scrolling |
| 001 FR-5 | browser | browser/flows.spec.js | FR-5 and FR-6 \| feedback stays current, focus survives refreshes and the shopper can sign out |
| 001 FR-5 | unit | common/src/test/java/reconciliation/common/JsonTest.java | FR-5 a request without data accepts only nothing or an empty object |
| 001 FR-6 | browser | browser/flows.spec.js | FR-5 and FR-6 \| a phone shows every table without sideways scrolling |
| 001 FR-6 | browser | browser/flows.spec.js | FR-5 and FR-6 \| feedback stays current, focus survives refreshes and the shopper can sign out |
| 001 FR-6 | unit | common/src/test/java/reconciliation/common/JsonTest.java | FR-6 timestamps are written in UTC without padding |
| 001 FR-6 | unit | frontend/shop/src/format.test.ts | FR-6 \| history shows the sign of every change |
| 001 FR-7 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | FR-7 NFR-4 004 FR-4 the operator rejects malformed requests and foreign sign-ins |
| 001 FR-7 | service | acceptance/src/test/java/reconciliation/acceptance/PagesIT.java | FR-5 FR-7 both pages arrive with everything they refer to |
| 001 FR-7 | browser | browser/flows.spec.js | FR-7 \| operator controls show the current mode and offer valid actions |
| 001 FR-7 | unit | common/src/test/java/reconciliation/common/SettingsTest.java | FR-7 the automatic delay accepts the documented units |
| 001 FR-7 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | FR-7 the controls report the stored mode |
| 001 FR-8 | docs | README.md | ## Demonstrate |
| 001 FR-8 | docs | docs/HANDOVER.md | ## Session exports |
| 001 FR-8 | command | scripts/export_sessions_test.py | python -B -m unittest discover -s scripts -p "*_test.py" |
| 001 NFR-1 | service | acceptance/src/test/java/reconciliation/acceptance/ConcurrencyIT.java | NFR-1 mixed parallel requests keep every rule |
| 001 NFR-1 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | NFR-1 credits race debit |
| 001 NFR-1 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | NFR-1 append-only ledger |
| 001 NFR-1 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 NFR-1 004 FR-4 a record outside its page's bounds stops the scan without a credit |
| 001 NFR-1 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | NFR-1 NFR-2 004 FR-4 a run that cannot store its outcome is taken over once storage recovers |
| 001 NFR-2 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | NFR-2 004 FR-4 the operator answers storage_unavailable while its database fails |
| 001 NFR-2 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | NFR-2 interrupted run |
| 001 NFR-2 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | NFR-1 NFR-2 004 FR-4 a run that cannot store its outcome is taken over once storage recovers |
| 001 NFR-2 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 NFR-2 004 FR-4 a scheduled run that cannot start does not stop later scheduled runs |
| 001 NFR-2 | service | acceptance/src/test/java/reconciliation/acceptance/UpgradeIT.java | NFR-2 databases of the Go version keep working |
| 001 NFR-2 | unit | common/src/test/java/reconciliation/common/ErrorHandlerTest.java | 001 NFR-2 a storage failure is storage_unavailable without its details |
| 001 NFR-3 | unit | common/src/test/java/reconciliation/common/JsonTest.java | NFR-3 a body over the limit is rejected, not truncated |
| 001 NFR-3 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | NFR-3 parallel workers never share a job |
| 001 NFR-4 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | FR-1 FR-2 FR-4 NFR-4 004 FR-4 the shop rejects malformed requests and notifications |
| 001 NFR-4 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | FR-7 NFR-4 004 FR-4 the operator rejects malformed requests and foreign sign-ins |
| 001 NFR-4 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | NFR-4 sessions and origins |
| 001 NFR-4 | unit | common/src/test/java/reconciliation/common/ConversionTest.java | NFR-4 the postgresql scheme, a default database, an explicit port and no password are accepted |
| 001 NFR-4 | unit | common/src/test/java/reconciliation/common/ErrorHandlerTest.java | 001 NFR-4 an unexpected failure is internal_error without its details |
| 001 NFR-4 | unit | common/src/test/java/reconciliation/common/SettingsTest.java | NFR-4 a database URL never leaks its password |
| 001 NFR-4 | unit | common/src/test/java/reconciliation/common/SignaturesTest.java | 001 NFR-4 passwords are compared exactly |
| 001 NFR-4 | unit | scripts/coverage-check.test.mjs | NFR-4 sessions |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/RequestGuardTest.java | 001 NFR-4 a cross-origin POST is rejected before it reaches the application |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/RequestGuardTest.java | 001 NFR-4 a same-origin POST passes |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/RequestGuardTest.java | 001 NFR-4 a same-origin POST over HTTPS passes |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/RequestGuardTest.java | 001 NFR-4 only the exact webhook path is exempt |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/RequestGuardTest.java | 001 NFR-4 requests other than POST are not subject to the origin check |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/RequestGuardTest.java | 001 NFR-4 a POST without an Origin header passes |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/RequestGuardTest.java | 001 NFR-4 a POST with an empty Origin header passes |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 a wrong password is rejected as invalid credentials |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 an unknown or missing user is rejected as invalid credentials |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 a signed-in cookie identifies its shopper |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 the session cookie is found among other cookies |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 a tampered session cookie is not accepted |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 an expired session cookie is not accepted |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 a correctly signed cookie with a non-numeric expiry is not accepted |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 a cookie with the wrong number of parts is not accepted |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 a correctly signed cookie for an unknown user is not accepted |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 a request without the session cookie is unauthenticated |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 a page showing another user cannot act for the signed-in one |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 a shopper is not an admin and an admin is not a shopper |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 the session cookie is HTTP-only, strict, site-wide and lasts 12 hours |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 the session cookie is secure when the request is |
| 001 NFR-4 | unit | shop/src/test/java/reconciliation/shop/SessionsTest.java | 001 NFR-4 sign-out clears the session cookie with the same attributes |
| 001 AC-1 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-1 AC-2 top-up lifecycle |
| 001 AC-1 | browser | browser/flows.spec.js | AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 \| shopper and operator flows |
| 001 AC-2 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-1 AC-2 top-up lifecycle |
| 001 AC-2 | browser | browser/flows.spec.js | AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 \| shopper and operator flows |
| 001 AC-2 | unit | frontend/shop/src/format.test.ts | AC-2 \| amounts are exact cents within the limits |
| 001 AC-2 | unit | scripts/coverage-check.test.mjs | AC-2 \| amounts |
| 001 AC-3 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-3 restart recovery |
| 001 AC-3 | browser | browser/flows.spec.js | AC-3 \| recovery after the shop restarts |
| 001 AC-3 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | AC-3 AC-4 AC-14 withheld, dropped and replayed notifications |
| 001 AC-4 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-4 AC-5 deduplication |
| 001 AC-4 | browser | browser/flows.spec.js | AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 \| shopper and operator flows |
| 001 AC-4 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | AC-3 AC-4 AC-14 withheld, dropped and replayed notifications |
| 001 AC-5 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-4 AC-5 deduplication |
| 001 AC-6 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-6 AC-7 AC-8 order races |
| 001 AC-6 | browser | browser/flows.spec.js | AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 \| shopper and operator flows |
| 001 AC-7 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-6 AC-7 AC-8 order races |
| 001 AC-7 | browser | browser/flows.spec.js | AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 \| shopper and operator flows |
| 001 AC-8 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-6 AC-7 AC-8 order races |
| 001 AC-8 | browser | browser/flows.spec.js | AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 \| shopper and operator flows |
| 001 AC-9 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-9 AC-14 untrusted and stale evidence |
| 001 AC-9 | browser | browser/flows.spec.js | AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 \| shopper and operator flows |
| 001 AC-9 | browser | browser/flows.spec.js | AC-9 \| changing accounts in one tab invalidates a stale tab action |
| 001 AC-9 | component | frontend/shop/src/App.test.tsx | sign-in and session (UF-1, 001 AC-9) |
| 001 AC-9 | component | frontend/shop/src/App.test.tsx | 001 AC-9 \| an account reply for another user signs the tab out with the session-changed message |
| 001 AC-9 | component | frontend/shop/src/App.test.tsx | 001 AC-9 \| a 401 on the account poll signs the tab out with the session-changed message |
| 001 AC-9 | component | frontend/shop/src/App.test.tsx | 001 AC-9 \| a 403 on a top-up signs the tab out and keeps the top-up key for later |
| 001 AC-9 | unit | operator/src/test/java/reconciliation/operator/AuthenticationTest.java | AC-9 anonymous requests are rejected |
| 001 AC-9 | unit | operator/src/test/java/reconciliation/operator/AuthenticationTest.java | AC-9 one credential does not open the other interface |
| 001 AC-9 | unit | operator/src/test/java/reconciliation/operator/AuthenticationTest.java | AC-9 cross-origin sign-in is rejected |
| 001 AC-9 | unit | operator/src/test/java/reconciliation/operator/AuthenticationTest.java | AC-9 sign-in sets a strict HTTP-only cookie |
| 001 AC-9 | unit | operator/src/test/java/reconciliation/operator/AuthenticationTest.java | AC-9 controls accept only their own origin |
| 001 AC-10 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-10 failed page |
| 001 AC-10 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | AC-10 paging keeps the bound of its first page |
| 001 AC-11 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-11 burst and replay |
| 001 AC-11 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | AC-11 expired leases consume the delivery budget |
| 001 AC-12 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-12 commit boundaries |
| 001 AC-12 | browser | browser/flows.spec.js | AC-12 \| a lost top-up response remains replayable after signing in again |
| 001 AC-12 | component | frontend/shop/src/App.test.tsx | top-ups (UF-1, 003 AC-6, 002 AC-6, 001 AC-12) |
| 001 AC-12 | component | frontend/shop/src/App.test.tsx | 001 AC-12 \| a lost top-up reply, then a retry sends the same Idempotency-Key |
| 001 AC-12 | component | frontend/shop/src/App.test.tsx | 001 AC-12 \| a lost payment reply offers a retry that sends the same key |
| 001 AC-12 | unit | frontend/shop/src/intents.test.ts | 001 AC-12 \| the key is reused after a thrown error (lost reply) |
| 001 AC-12 | unit | frontend/shop/src/intents.test.ts | 001 AC-12 \| the key is reused after a 5xx reply |
| 001 AC-12 | unit | frontend/shop/src/intents.test.ts | 001 AC-12 \| the key is dropped after a 2xx reply, so the next intent gets a new key |
| 001 AC-12 | unit | frontend/shop/src/intents.test.ts | 001 AC-12 \| the key is dropped after a 4xx reply other than 401 or 403 |
| 001 AC-12 | unit | frontend/shop/src/intents.test.ts | 001 AC-12 \| a 401 or 403 reply is denied and keeps the key |
| 001 AC-12 | unit | frontend/shop/src/intents.test.ts | 001 AC-12 \| keys are kept per user and per intent |
| 001 AC-12 | unit | frontend/shop/src/intents.test.ts | 001 AC-12 \| a key stored before a reload is used for the next submission |
| 001 AC-12 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | AC-12 registration replays and rejects changes |
| 001 AC-13 | docs | docs/HANDOVER.md | ## Operations |
| 001 AC-13 | command | scripts/export_sessions_test.py | python -B -m unittest discover -s scripts -p "*_test.py" |
| 001 AC-14 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-9 AC-14 untrusted and stale evidence |
| 001 AC-14 | browser | browser/flows.spec.js | AC-14 \| the operator sees a contradictory notification |
| 001 AC-14 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | AC-3 AC-4 AC-14 withheld, dropped and replayed notifications |
| 001 AC-15 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-15 registration isolation |
| 001 AC-16 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 FR-4 AC-16 a scan reports an unfinished registration only once it is overdue |

## 002 · Storefront UI

| ID | Level | File | Evidence |
|---|---|---|---|
| 002 FR-1 | browser | browser/storefront.spec.js | 002 FR-1 \| signing out clears the catalog search |
| 002 FR-2 | unit | frontend/shop/src/catalog.test.ts | 002 FR-2 \| catalog |
| 002 FR-2 | unit | frontend/shop/src/catalog.test.ts | 002 FR-2 \| has at least 8 products in at least 4 categories |
| 002 FR-2 | unit | frontend/shop/src/catalog.test.ts | 002 FR-2 \| every product has a unique id |
| 002 FR-2 | unit | frontend/shop/src/catalog.test.ts | 002 FR-2 \| the featured product exists |
| 002 FR-3 | browser | browser/storefront.spec.js | 002 AC-3 \| the wishlist toggle stays in the tab and sends nothing |
| 002 FR-3 | component | frontend/shop/src/Storefront.test.tsx | visitor catalog (002 AC-2, AC-3) |
| 002 FR-4 | unit | frontend/shop/src/catalog.test.ts | 002 AC-4 \| orders map to catalog products deterministically |
| 002 FR-4 | unit | frontend/shop/src/catalog.test.ts | 002 AC-4 \| seed orders map to their fixed products, all priced $80.00 |
| 002 FR-4 | browser | browser/storefront.spec.js | 002 AC-5 \| a seeded order shows as its product, and the header shows the balance |
| 002 FR-4 | component | frontend/shop/src/App.test.tsx | paying orders (UF-5, 002 AC-5) |
| 002 FR-5 | browser | browser/storefront.spec.js | 002 AC-6 \| a quick amount fills the field and starts no top-up |
| 002 FR-5 | component | frontend/shop/src/App.test.tsx | top-ups (UF-1, 003 AC-6, 002 AC-6, 001 AC-12) |
| 002 FR-6 | browser | browser/storefront.spec.js | 002 AC-5 \| a seeded order shows as its product, and the header shows the balance |
| 002 FR-6 | component | frontend/shop/src/App.test.tsx | paying orders (UF-5, 002 AC-5) |
| 002 FR-7 | browser | browser/storefront.spec.js | 002 AC-1 \| a signed-out visitor sees the storefront and a sign-in link |
| 002 FR-8 | browser | browser/storefront.spec.js | 002 AC-10 \| the admin back office shows no store, and Ledgerline counts match its records |
| 002 FR-8 | component | frontend/shop/src/RunsView.test.tsx | 002 AC-10 \| the admin view is a back office with no catalog, search or wallet |
| 002 FR-9 | browser | browser/storefront.spec.js | 002 AC-10 \| the admin back office shows no store, and Ledgerline counts match its records |
| 002 FR-9 | component | frontend/shop/src/RunsView.test.tsx | 002 AC-10 \| the admin view is a back office with no catalog, search or wallet |
| 002 NFR-1 | command | browser/run-compose.mjs | npm run test:compose, with flows.spec.js assertions unchanged since 001 |
| 002 NFR-2 | browser | browser/storefront.spec.js | 002 AC-8 \| shop and operator pages load only their own script and stylesheet |
| 002 NFR-3 | browser | browser/storefront.spec.js | 002 AC-9 \| the shop, signed out, as a shopper and as admin, and the operator page fit a 375 px phone |
| 002 NFR-4 | browser | browser/storefront.spec.js | 002 AC-11 \| focus is visible, art is hidden from assistive technology and reduced motion stops animation |
| 002 NFR-5 | browser | browser/storefront.spec.js | 002 AC-3 \| the wishlist toggle stays in the tab and sends nothing |
| 002 NFR-5 | component | frontend/shop/src/Storefront.test.tsx | visitor catalog (002 AC-2, AC-3) |
| 002 AC-1 | browser | browser/storefront.spec.js | 002 AC-1 \| a signed-out visitor sees the storefront and a sign-in link |
| 002 AC-2 | browser | browser/storefront.spec.js | 002 AC-2 \| search and categories narrow the catalog, and an empty result can be cleared |
| 002 AC-2 | component | frontend/shop/src/Storefront.test.tsx | visitor catalog (002 AC-2, AC-3) |
| 002 AC-2 | component | frontend/shop/src/Storefront.test.tsx | 002 AC-2 \| a visitor sees the whole catalog with prices, the featured product and a sign-in link |
| 002 AC-2 | unit | frontend/shop/src/catalog.test.ts | 002 AC-2 \| search and category filter |
| 002 AC-2 | unit | frontend/shop/src/catalog.test.ts | 002 AC-2 \| empty query and null category match everything |
| 002 AC-2 | unit | frontend/shop/src/catalog.test.ts | 002 AC-2 \| name fragment is case-insensitive and trimmed |
| 002 AC-2 | unit | frontend/shop/src/catalog.test.ts | 002 AC-2 \| category filter is exact |
| 002 AC-2 | unit | frontend/shop/src/catalog.test.ts | 002 AC-2 \| query and category combine |
| 002 AC-2 | unit | frontend/shop/src/catalog.test.ts | 002 AC-2 \| no match returns an empty list |
| 002 AC-3 | browser | browser/storefront.spec.js | 002 AC-3 \| the wishlist toggle stays in the tab and sends nothing |
| 002 AC-3 | component | frontend/shop/src/Storefront.test.tsx | visitor catalog (002 AC-2, AC-3) |
| 002 AC-3 | component | frontend/shop/src/Storefront.test.tsx | 002 AC-3 \| typing in the search filters the catalog by product name |
| 002 AC-3 | component | frontend/shop/src/Storefront.test.tsx | 002 AC-3 \| a category pill filters the catalog and shows as pressed |
| 002 AC-3 | component | frontend/shop/src/Storefront.test.tsx | 002 AC-3 \| nothing matching shows the empty state, and clearing it restores the catalog and focuses search |
| 002 AC-3 | component | frontend/shop/src/Storefront.test.tsx | 002 AC-3 \| submitting the search scrolls to the results without a request |
| 002 AC-3 | component | frontend/shop/src/Storefront.test.tsx | 002 AC-3 \| the wishlist toggle flips its pressed state, stays in the tab and sends no request |
| 002 AC-3 | component | frontend/shop/src/Storefront.test.tsx | 002 AC-3 \| a saved wishlist is read back, and a broken one is ignored |
| 002 AC-3 | component | frontend/shop/src/Storefront.test.tsx | 002 AC-3 \| the toggle still works when storage refuses the write |
| 002 AC-4 | unit | frontend/shop/src/catalog.test.ts | 002 AC-4 \| orders map to catalog products deterministically |
| 002 AC-4 | unit | frontend/shop/src/catalog.test.ts | 002 AC-4 \| seed orders map to their fixed products, all priced $80.00 |
| 002 AC-4 | unit | frontend/shop/src/catalog.test.ts | 002 AC-4 \| random order IDs map to the same catalog product every time |
| 002 AC-4 | unit | frontend/shop/src/catalog.test.ts | 002 AC-4 \| prototype keys map to a catalog product |
| 002 AC-4 | unit | frontend/shop/src/catalog.test.ts | 002 AC-4 \| mapping spreads over more than one product |
| 002 AC-5 | browser | browser/storefront.spec.js | 002 AC-5 \| a seeded order shows as its product, and the header shows the balance |
| 002 AC-5 | component | frontend/shop/src/App.test.tsx | paying orders (UF-5, 002 AC-5) |
| 002 AC-5 | component | frontend/shop/src/App.test.tsx | 002 AC-5 \| order rows show the product name and the order's own price |
| 002 AC-5 | component | frontend/shop/src/App.test.tsx | 002 AC-5 \| a shopper with no orders sees the empty note with a link to the catalog |
| 002 AC-6 | browser | browser/storefront.spec.js | 002 AC-6 \| a quick amount fills the field and starts no top-up |
| 002 AC-6 | component | frontend/shop/src/App.test.tsx | top-ups (UF-1, 003 AC-6, 002 AC-6, 001 AC-12) |
| 002 AC-6 | component | frontend/shop/src/App.test.tsx | 002 AC-6 \| a quick amount fills the field and sends nothing |
| 002 AC-7 | command | browser/run-compose.mjs | npm run test:compose, with flows.spec.js assertions unchanged since 001 |
| 002 AC-8 | browser | browser/storefront.spec.js | 002 AC-8 \| shop and operator pages load only their own script and stylesheet |
| 002 AC-9 | browser | browser/storefront.spec.js | 002 AC-9 \| the shop, signed out, as a shopper and as admin, and the operator page fit a 375 px phone |
| 002 AC-10 | browser | browser/storefront.spec.js | 002 AC-10 \| the admin back office shows no store, and Ledgerline counts match its records |
| 002 AC-10 | component | frontend/shop/src/RunsView.test.tsx | 002 AC-10 \| the admin view is a back office with no catalog, search or wallet |
| 002 AC-11 | browser | browser/storefront.spec.js | 002 AC-11 \| focus is visible, art is hidden from assistive technology and reduced motion stops animation |

## 003 · Localization

| ID | Level | File | Evidence |
|---|---|---|---|
| 003 FR-1 | browser | browser/i18n.spec.js | 003 AC-1 \| with no saved choice and an English browser, the shop and the operator page are Russian |
| 003 FR-1 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-1 \| with no saved choice the page is in Russian, with the Russian lang and title |
| 003 FR-2 | component | frontend/operator/src/App.test.tsx | 004 UF-8 003 FR-2 \| feedback is reworded when the language changes |
| 003 FR-2 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 FR-2 \| the switcher buttons are plain buttons named RU and EN, each in its own language |
| 003 FR-2 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 FR-2 \| useSay stores a message function, not its result, so it can be reworded |
| 003 FR-3 | browser | browser/i18n.spec.js | 003 AC-2 \| EN switches at once without a request, survives a reload and a new tab, and RU switches back |
| 003 FR-3 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-2 \| switching to EN changes the text, lang and title at once and saves the choice |
| 003 FR-3 | browser | browser/i18n.spec.js | 003 AC-3 \| an unknown saved value or throwing storage shows Russian and the page stays usable |
| 003 FR-3 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-3 \| a throwing localStorage still renders Russian and switches in memory |
| 003 FR-4 | unit | frontend/operator/src/messages.test.ts | 003 FR-4 \| Russian field labels stay unique, so each label finds one control |
| 003 FR-5 | unit | frontend/shop/src/messages.test.ts | 003 FR-5 \| the top-up message uses the Russian status label |
| 003 FR-6 | unit | frontend/operator/src/messages.test.ts | 003 FR-6 \| an unknown code falls back to the raw code in both languages |
| 003 FR-6 | unit | frontend/shared/src/i18n.test.ts | 003 FR-6 \| returns an own value |
| 003 FR-6 | unit | frontend/shared/src/i18n.test.ts | 003 FR-6 \| an undefined key gives undefined |
| 003 FR-6 | unit | frontend/shop/src/messages.test.ts | 003 FR-6 \| label still turns underscores into spaces |
| 003 FR-7 | unit | frontend/operator/src/messages.test.ts | 003 FR-7 \| the cents suffix uses Russian plural forms and keeps today's English text |
| 003 FR-7 | unit | frontend/shared/src/i18n.test.ts | 003 FR-7 \| money |
| 003 FR-7 | unit | frontend/shared/src/i18n.test.ts | 003 FR-7 \| wholeMoney |
| 003 FR-7 | unit | frontend/shared/src/i18n.test.ts | 003 FR-7 \| number |
| 003 FR-7 | unit | frontend/shared/src/i18n.test.ts | 003 FR-7 \| oneDecimal |
| 003 FR-7 | unit | frontend/shop/src/messages.test.ts | 003 FR-7 \| plural forms |
| 003 FR-7 | unit | frontend/shop/src/messages.test.ts | 003 FR-7 \| catalog count, with and without a category |
| 003 FR-7 | unit | frontend/shop/src/messages.test.ts | 003 FR-7 \| Showing X of Y runs |
| 003 FR-7 | unit | frontend/shop/src/messages.test.ts | 003 FR-7 \| run counts |
| 003 FR-7 | unit | frontend/shop/src/messages.test.ts | 003 FR-7 \| review counts and the rating text |
| 003 FR-7 | unit | frontend/shop/src/messages.test.ts | 003 FR-7 and FR-9 \| Russian money and amounts |
| 003 FR-7 | unit | frontend/shop/src/messages.test.ts | 003 FR-7 \| money follows the language |
| 003 FR-8 | browser | browser/i18n.spec.js | 003 AC-7 \| the Russian catalog matches Russian types, keeps a category across a switch and uses plural forms |
| 003 FR-8 | unit | frontend/shop/src/catalog.test.ts | 003 AC-7 \| catalog text in Russian |
| 003 FR-9 | unit | frontend/shop/src/messages.test.ts | 003 FR-7 and FR-9 \| Russian money and amounts |
| 003 FR-9 | unit | frontend/shop/src/messages.test.ts | 003 FR-9 \| the validation message states the limits in the Russian money format |
| 003 FR-10 | component | frontend/operator/src/App.test.tsx | 004 UF-8 003 FR-10 \| the mode options are translated but keep the server values |
| 003 FR-10 | component | frontend/operator/src/App.test.tsx | 004 UF-8 003 FR-10 \| the status and delivery options are translated but keep the server values |
| 003 NFR-1 | browser | browser/i18n.spec.js | 003 NFR-1 \| the config's English pin reaches every kind of page a test opens |
| 003 NFR-1 | unit | frontend/operator/src/messages.test.ts | 003 NFR-1 \| English strings equal today's text |
| 003 NFR-1 | unit | frontend/shop/src/messages.test.ts | 003 NFR-1 \| English is exactly the 001 and 002 text |
| 003 NFR-1 | unit | frontend/shop/src/messages.test.ts | 003 NFR-1 \| key English strings |
| 003 NFR-2 | browser | browser/i18n.spec.js | 003 AC-10 \| in Russian both pages load only their own script and stylesheet and fit a 375 px phone |
| 003 NFR-3 | unit | frontend/operator/src/messages.test.ts | 003 AC-4 \| English and Russian have the same keys at every depth, apart from the code map |
| 003 NFR-3 | unit | frontend/operator/src/messages.test.ts | 003 AC-4 \| no value is empty in either language |
| 003 NFR-4 | browser | browser/i18n.spec.js | 003 AC-10 \| in Russian both pages load only their own script and stylesheet and fit a 375 px phone |
| 003 NFR-5 | unit | frontend/operator/src/messages.test.ts | 003 NFR-5 \| the switcher's group name avoids every word the browser tests match |
| 003 AC-1 | browser | browser/i18n.spec.js | 003 AC-1 \| with no saved choice and an English browser, the shop and the operator page are Russian |
| 003 AC-1 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-1 \| with no saved choice the page is in Russian, with the Russian lang and title |
| 003 AC-2 | browser | browser/i18n.spec.js | 003 AC-2 \| EN switches at once without a request, survives a reload and a new tab, and RU switches back |
| 003 AC-2 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-2 \| switching to EN changes the text, lang and title at once and saves the choice |
| 003 AC-2 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-2 \| the saved choice survives a remount |
| 003 AC-3 | browser | browser/i18n.spec.js | 003 AC-3 \| an unknown saved value or throwing storage shows Russian and the page stays usable |
| 003 AC-3 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-3 \| a throwing localStorage still renders Russian and switches in memory |
| 003 AC-3 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-3 \| a localStorage that cannot even be read still renders Russian and switches |
| 003 AC-3 | unit | frontend/shared/src/i18n.test.ts | 003 AC-3 \| ru when getting the storage throws |
| 003 AC-3 | unit | frontend/shared/src/i18n.test.ts | 003 AC-3 \| ru when getItem throws |
| 003 AC-3 | unit | frontend/shared/src/i18n.test.ts | 003 AC-3 \| reads under the ui-lang key |
| 003 AC-3 | unit | frontend/shared/src/i18n.test.ts | 003 AC-3 \| stores the choice under ui-lang |
| 003 AC-3 | unit | frontend/shared/src/i18n.test.ts | 003 AC-3 \| does not throw when getting the storage throws |
| 003 AC-3 | unit | frontend/shared/src/i18n.test.ts | 003 AC-3 \| does not throw when setItem throws |
| 003 AC-4 | unit | frontend/operator/src/messages.test.ts | 003 AC-4 \| English and Russian have the same keys at every depth, apart from the code map |
| 003 AC-4 | unit | frontend/operator/src/messages.test.ts | 003 AC-4 \| no value is empty in either language |
| 003 AC-4 | unit | frontend/operator/src/messages.test.ts | 003 AC-4 \| Russian words every operator code, and English keeps today's output |
| 003 AC-4 | unit | frontend/operator/src/messages.test.ts | 003 AC-4 \| OPERATOR_CODES cannot drift from the server |
| 003 AC-4 | unit | frontend/operator/src/messages.test.ts | 003 AC-4 \| every status and delivery value in schema.sql is listed and worded in Russian |
| 003 AC-4 | unit | frontend/operator/src/messages.test.ts | 003 AC-4 \| every DemoController delivery and mode is listed and worded in Russian |
| 003 AC-4 | unit | frontend/shop/src/messages.test.ts | 003 AC-4 \| both dictionaries are complete |
| 003 AC-4 | unit | frontend/shop/src/messages.test.ts | 003 AC-4 \| en and ru have the same keys at every depth, apart from codes and errors |
| 003 AC-4 | unit | frontend/shop/src/messages.test.ts | 003 AC-4 \| no value is empty in either language |
| 003 AC-4 | unit | frontend/shop/src/messages.test.ts | 003 AC-4 \| English leaves the code maps empty, so it keeps the 001 fallbacks |
| 003 AC-4 | unit | frontend/shop/src/messages.test.ts | 003 AC-4 \| every server code has a Russian label and every API error a Russian sentence |
| 003 AC-4 | unit | frontend/shop/src/messages.test.ts | 003 AC-4 \| unknown and prototype codes fall back per call site in Russian too |
| 003 AC-4 | unit | frontend/shop/src/messages.test.ts | 003 AC-4 \| SERVER_CODES cannot drift from the server |
| 003 AC-4 | unit | frontend/shop/src/messages.test.ts | 003 AC-4 \| every status, source and outcome value in schema.sql is listed |
| 003 AC-4 | unit | frontend/shop/src/messages.test.ts | 003 AC-4 \| every Outcome.java reason is listed |
| 003 AC-5 | browser | browser/i18n.spec.js | 003 AC-5 and AC-6 \| a shopper's account in Russian, a comma amount, and a switch that keeps data and focus |
| 003 AC-5 | unit | frontend/shop/src/messages.test.ts | 003 AC-5 \| order payment text in both languages |
| 003 AC-5 | unit | frontend/shop/src/messages.test.ts | 003 AC-5 \| order paid |
| 003 AC-5 | unit | frontend/shop/src/messages.test.ts | 003 AC-5 \| insufficient funds states the missing amount in each money format |
| 003 AC-5 | unit | frontend/shop/src/messages.test.ts | 003 AC-5 \| the Pay and Retry button wording |
| 003 AC-6 | browser | browser/i18n.spec.js | 003 AC-5 and AC-6 \| a shopper's account in Russian, a comma amount, and a switch that keeps data and focus |
| 003 AC-6 | component | frontend/shop/src/App.test.tsx | top-ups (UF-1, 003 AC-6, 002 AC-6, 001 AC-12) |
| 003 AC-6 | component | frontend/shop/src/App.test.tsx | 003 AC-6 \| invalid amounts send no top-up and show the localized limit message |
| 003 AC-6 | component | frontend/shop/src/App.test.tsx | 003 AC-6 \| a comma or a dot amount is sent as exact cents |
| 003 AC-7 | browser | browser/i18n.spec.js | 003 AC-7 \| the Russian catalog matches Russian types, keeps a category across a switch and uses plural forms |
| 003 AC-7 | unit | frontend/shop/src/catalog.test.ts | 003 AC-7 \| catalog text in Russian |
| 003 AC-7 | unit | frontend/shop/src/catalog.test.ts | 003 AC-7 \| a Russian product type matches in Russian only |
| 003 AC-7 | unit | frontend/shop/src/catalog.test.ts | 003 AC-7 \| a brand part matches in both languages |
| 003 AC-7 | unit | frontend/shop/src/catalog.test.ts | 003 AC-7 \| every product and category has Russian text |
| 003 AC-7 | unit | frontend/shop/src/catalog.test.ts | 003 AC-7 \| the category key is the English name in either language |
| 003 AC-8 | browser | browser/i18n.spec.js | 003 AC-8 \| reconciliation and the operator page in Russian send the same values to the server |
| 003 AC-9 | browser | browser/i18n.spec.js | 003 NFR-1 \| the config's English pin reaches every kind of page a test opens |
| 003 AC-9 | command | browser/run-compose.mjs | npm run test:compose |
| 003 AC-10 | browser | browser/i18n.spec.js | 003 AC-10 \| in Russian both pages load only their own script and stylesheet and fit a 375 px phone |
| 003 AC-11 | browser | browser/i18n.spec.js | 003 AC-11 \| the switcher works from the keyboard with a visible focus ring on both pages |
| 003 AC-11 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-11 \| the switcher works from the keyboard with Enter and Space and shows the pressed state |

## 004 · Test coverage

| ID | Level | File | Evidence |
|---|---|---|---|
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | sign-in and session (UF-1, 001 AC-9) |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | 004 UF-1 \| signing in sends the credentials and loads the shopper's account |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | 004 UF-1 \| a rejected sign-in shows the failure and stays signed out |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | 004 UF-1 \| a lost sign-in reply asks to try again |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | 004 UF-1 \| signing out returns to the sign-in form and stops showing the account |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | 004 UF-1 \| a failed sign-out keeps the session and says so |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | top-ups (UF-1, 003 AC-6, 002 AC-6, 001 AC-12) |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | 004 UF-1 \| a top-up shows pending, then confirmed when the polled account changes |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | 004 UF-1 \| a failed top-up is shown as failed |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | 004 UF-1 \| a rejected top-up shows the server's reason |
| 004 UF-1 | component | frontend/shop/src/App.test.tsx | 004 UF-1 \| the add-funds button is disabled while a top-up is on its way |
| 004 UF-2 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-1 AC-2 top-up lifecycle |
| 004 UF-2 | browser | browser/flows.spec.js | AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 \| shopper and operator flows |
| 004 UF-3 | component | frontend/shop/src/RunsView.test.tsx | admin reconciliation view (UF-3, UF-4, 001 FR-4) |
| 004 UF-3 | component | frontend/shop/src/RunsView.test.tsx | 004 UF-3 \| a run lists the recovered credit with its reference, amount, time and operator payment |
| 004 UF-3 | component | frontend/shop/src/RunsView.test.tsx | 004 UF-3 \| starting a run on demand shows its ID and the new run after the refresh |
| 004 UF-3 | component | frontend/shop/src/RunsView.test.tsx | 004 UF-3 \| a run already in progress is reported as run_busy with its ID |
| 004 UF-3 | component | frontend/shop/src/RunsView.test.tsx | 004 UF-3 \| run_busy without an ID, a lost reply, and a start in progress |
| 004 UF-4 | component | frontend/shop/src/RunsView.test.tsx | admin reconciliation view (UF-3, UF-4, 001 FR-4) |
| 004 UF-4 | component | frontend/shop/src/RunsView.test.tsx | 004 UF-4 \| a late webhook after recovery is counted as already processed, with nothing recovered |
| 004 UF-5 | component | frontend/shop/src/App.test.tsx | paying orders (UF-5, 002 AC-5) |
| 004 UF-5 | component | frontend/shop/src/App.test.tsx | 004 UF-5 \| paying an order from the balance succeeds |
| 004 UF-5 | component | frontend/shop/src/App.test.tsx | 004 UF-5 \| insufficient funds leaves the order retryable; after a top-up a retry with a new key succeeds |
| 004 UF-5 | component | frontend/shop/src/App.test.tsx | 004 UF-5 \| an order that is already paid says so |
| 004 UF-6 | component | frontend/shop/src/App.test.tsx | 004 UF-6 \| a failed refresh says it retries, and the next good poll clears the message |
| 004 UF-6 | component | frontend/shop/src/App.test.tsx | balance and history (UF-6) |
| 004 UF-6 | component | frontend/shop/src/App.test.tsx | 004 UF-6 \| the balance shows in the header and the wallet, and history shows signs and sources |
| 004 UF-7 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-6 AC-7 AC-8 order races |
| 004 UF-7 | browser | browser/flows.spec.js | AC-1, AC-2, AC-4, AC-6, AC-7, AC-8 and AC-9 \| shopper and operator flows |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| operator sign-in |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| signed out, the page shows the sign-in form with no error and no controls |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| a load failure other than a missing session is shown translated |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| a reload with an expired session lands on the sign-in form, without an error |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| operator records |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| no records shows the empty note and zero counts |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| refresh reads the records again and shows new ones |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 003 FR-10 \| the mode options are translated but keep the server values |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 003 FR-10 \| the status and delivery options are translated but keep the server values |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| operator decision form |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| picking a record fills the form for its status |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 \| a typed shop reference is sent encoded in the path |
| 004 UF-8 | component | frontend/operator/src/App.test.tsx | 004 UF-8 003 FR-2 \| feedback is reworded when the language changes |
| 004 UF-8 | unit | scripts/coverage-check.test.mjs | 004 UF-8 \| a decision: $status |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 \| language provider |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-1 \| with no saved choice the page is in Russian, with the Russian lang and title |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-2 \| switching to EN changes the text, lang and title at once and saves the choice |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-2 \| the saved choice survives a remount |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-3 \| a throwing localStorage still renders Russian and switches in memory |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-3 \| a localStorage that cannot even be read still renders Russian and switches |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 AC-11 \| the switcher works from the keyboard with Enter and Space and shows the pressed state |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 FR-2 \| the switcher buttons are plain buttons named RU and EN, each in its own language |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 \| useLang outside its provider fails loudly |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 \| feedback state |
| 004 UF-9 | component | frontend/shared/src/LangContext.test.tsx | 004 UF-9 003 FR-2 \| useSay stores a message function, not its result, so it can be reworded |
| 004 UF-9 | component | frontend/shop/src/App.test.tsx | 004 UF-9 \| switching to English rewords the shopper's page and feedback |
| 004 UF-9 | component | frontend/shop/src/Storefront.test.tsx | 004 UF-9 \| the catalog switches to English and filters by English names |
| 004 UF-10 | service | acceptance/src/test/java/reconciliation/acceptance/AcceptanceIT.java | AC-11 burst and replay |
| 004 UF-10 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | AC-11 expired leases consume the delivery budget |
| 004 UF-10 | service | acceptance/src/test/java/reconciliation/acceptance/ConcurrencyIT.java | NFR-1 mixed parallel requests keep every rule |
| 004 UF-10 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | NFR-1 credits race debit |
| 004 UF-10 | unit | common/src/test/java/reconciliation/common/JsonTest.java | NFR-3 a body over the limit is rejected, not truncated |
| 004 UF-10 | service | operator/src/test/java/reconciliation/operator/OperatorContractTest.java | NFR-3 parallel workers never share a job |
| 004 FR-1 | command | acceptance/src/test/java/reconciliation/acceptance/Coverage.java | cd frontend && npm ci && npm run build && cd .. && mvn verify -Pcoverage (with the database variables) |
| 004 FR-2 | component | frontend/shop/src/App.smoke.test.tsx | 004 FR-2 \| the shop page renders under jsdom with a fake network |
| 004 FR-2 | component | frontend/shop/src/App.smoke.test.tsx | 004 FR-2 \| a signed-in tab reads its account through the fake network |
| 004 FR-2 | component | frontend/shop/src/App.smoke.test.tsx | 004 FR-2 \| the entry module mounts the page into #root |
| 004 FR-3 | unit | scripts/coverage-check.test.mjs | 004 FR-3 \| test, test.describe, describe, it and @DisplayName titles match in any quotes |
| 004 FR-3 | unit | scripts/coverage-check.test.mjs | 004 FR-3 \| table cells keep escaped pipes |
| 004 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | FR-1 FR-2 FR-4 NFR-4 004 FR-4 the shop rejects malformed requests and notifications |
| 004 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | FR-7 NFR-4 004 FR-4 the operator rejects malformed requests and foreign sign-ins |
| 004 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/ContractsIT.java | NFR-2 004 FR-4 the operator answers storage_unavailable while its database fails |
| 004 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 FR-4 004 FR-4 a malformed operator record is reported and the scan goes on |
| 004 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 NFR-1 004 FR-4 a record outside its page's bounds stops the scan without a credit |
| 004 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | NFR-1 NFR-2 004 FR-4 a run that cannot store its outcome is taken over once storage recovers |
| 004 FR-4 | service | acceptance/src/test/java/reconciliation/acceptance/RulesIT.java | FR-3 NFR-2 004 FR-4 a scheduled run that cannot start does not stop later scheduled runs |
| 004 FR-4 | unit | common/src/test/java/reconciliation/common/ErrorHandlerTest.java | 004 FR-4 an unknown path is not_found |
| 004 FR-4 | unit | common/src/test/java/reconciliation/common/ErrorHandlerTest.java | 004 FR-4 a wrong method is method_not_allowed and names the allowed ones |
| 004 FR-4 | unit | common/src/test/java/reconciliation/common/ErrorHandlerTest.java | 004 FR-4 a wrong method without known alternatives is still method_not_allowed |
| 004 FR-5 | command | shop/src/test/java/reconciliation/shop/SessionsTest.java | mvn test -pl shop,common -am (no database variables) |
| 004 FR-6 | unit | frontend/shop/src/api.test.ts | 004 FR-6 \| a read is a GET with the shopper header and no body |
| 004 FR-6 | unit | frontend/shop/src/api.test.ts | 004 FR-6 \| a mutation is a POST with JSON, the shopper header and the Idempotency-Key |
| 004 FR-6 | unit | frontend/shop/src/api.test.ts | 004 FR-6 \| without a user or key those headers are left out |
| 004 FR-6 | unit | frontend/shop/src/api.test.ts | 004 FR-6 \| a 204 reply reads as an empty object |
| 004 FR-6 | unit | frontend/shop/src/api.test.ts | 004 FR-6 \| an error reply is not ok and keeps its status and error code |
| 004 FR-7 | unit | scripts/coverage-check.test.mjs | 004 AC-8 \| coverage at or above every floor passes |
| 004 FR-7 | unit | scripts/coverage-check.test.mjs | 004 AC-8 \| coverage below a floor fails and names each metric |
| 004 FR-8 | command | browser/run-compose.mjs | npm run test:compose -- storefront.spec.js:419 --repeat-each=10 |
| 004 NFR-1 | component | frontend/operator/src/App.test.tsx | 004 AC-14 \| a rejected mode is shown translated |
| 004 NFR-1 | unit | frontend/operator/src/messages.test.ts | 004 AC-14 \| English and Russian word every error code and the network message |
| 004 NFR-2 | command | - | git diff of existing test files against 2299a7c^ shows no changed assertion |
| 004 NFR-3 | command | - | npx vitest run --sequence.shuffle and mvn verify -Djunit.jupiter.testmethod.order.default=random |
| 004 NFR-4 | docs | docs/COVERAGE.md | ## Cost |
| 004 NFR-5 | command | - | git grep for password values in tests, reports and logs |
| 004 AC-1 | command | acceptance/src/test/java/reconciliation/acceptance/Coverage.java | mvn verify -Pcoverage, then the RequestGuard cross-origin branch is covered in acceptance/target/site/jacoco-aggregate/jacoco.xml |
| 004 AC-2 | command | acceptance/src/test/java/reconciliation/acceptance/ServiceProcess.java | mvn verify without -Pcoverage: same per-class test counts, no -javaagent |
| 004 AC-3 | command | frontend/vite.config.ts | cd frontend && npm run coverage (lists shop/src/main.tsx and operator/src/main.tsx) |
| 004 AC-4 | unit | scripts/coverage-check.test.mjs | 004 AC-4 \| a complete matrix passes |
| 004 AC-4 | unit | scripts/coverage-check.test.mjs | 004 AC-4 \| a renamed title and a missing AC are both named |
| 004 AC-4 | unit | scripts/coverage-check.test.mjs | 004 AC-4 \| a missing file, an unknown level and an ID no spec defines are reported |
| 004 AC-4 | unit | scripts/coverage-check.test.mjs | 004 AC-4 \| docs evidence must appear in the document |
| 004 AC-4 | unit | scripts/coverage-check.test.mjs | 004 AC-4 \| a missing matrix fails |
| 004 AC-5 | unit | scripts/coverage-check.test.mjs | 004 AC-5 \| uncovered lines outside the exclusions are listed with class and method, excluded ones are not |
| 004 AC-5 | unit | scripts/coverage-check.test.mjs | 004 AC-5 \| with every uncovered method excluded the list is empty |
| 004 AC-6 | command | shop/src/test/java/reconciliation/shop/SessionsTest.java | mvn test -pl shop,common -am (no database variables), no <skipped in the surefire reports |
| 004 AC-7 | command | frontend/vite.config.ts | cd frontend && npm run coverage, then node scripts/coverage-check.mjs floor --pages frontend/coverage/coverage-summary.json |
| 004 AC-8 | unit | scripts/coverage-check.test.mjs | 004 AC-8 \| coverage at or above every floor passes |
| 004 AC-8 | unit | scripts/coverage-check.test.mjs | 004 AC-8 \| coverage below a floor fails and names each metric |
| 004 AC-8 | unit | scripts/coverage-check.test.mjs | 004 AC-8 \| either report can be checked alone |
| 004 AC-8 | unit | scripts/coverage-check.test.mjs | 004 AC-8 \| bad usage and an exclusion without a reason exit 2 |
| 004 AC-9 | command | browser/run-compose.mjs | npm run test:compose -- storefront.spec.js:419 --repeat-each=10, then five fresh npm run test:compose runs |
| 004 AC-10 | command | - | npm test, npm run build, mvn verify, npm run test:compose and the exporter tests, then the git diff check |
| 004 AC-11 | command | - | npx vitest run --sequence.shuffle and mvn verify -Djunit.jupiter.testmethod.order.default=random |
| 004 AC-12 | docs | docs/COVERAGE.md | ## Cost |
| 004 AC-13 | command | - | git grep for password values in tests, reports and logs |
| 004 AC-14 | component | frontend/operator/src/App.test.tsx | 004 AC-14 \| a rejected mode is shown translated |
| 004 AC-14 | unit | frontend/operator/src/messages.test.ts | 004 AC-14 \| English and Russian word every error code and the network message |
| 004 AC-14 | unit | frontend/operator/src/messages.test.ts | 004 AC-14 \| OPERATOR_CODES.errors cannot drift from the operator's errors |
| 004 AC-14 | unit | frontend/operator/src/messages.test.ts | 004 AC-14 \| every ApiException code the operator throws is listed, apart from the shop API's own |
| 004 AC-14 | unit | frontend/operator/src/messages.test.ts | 004 AC-14 \| every exempt code is still thrown, so the exemption list cannot go stale |

## 005 · Sign-in page

| ID | Level | File | Evidence |
|---|---|---|---|
| 005 FR-1 | browser | browser/signin.spec.js | 005 AC-2 and AC-12 \| the header link opens the sign-in page without a reload, with Username focused |
| 005 FR-1 | browser | browser/signin.spec.js | 005 AC-10 \| the sign-in page fits a 375 px phone in English and Russian, with a focus ring on every control |
| 005 FR-1 | browser | browser/signin.spec.js | 005 AC-10 \| at 375 px the header's sign-in link is on screen and reachable by keyboard, in English and Russian |
| 005 FR-1 | service | acceptance/src/test/java/reconciliation/acceptance/PagesIT.java | 005 AC-9 AC-13 the shop serves its page at /sign-in and nowhere new |
| 005 FR-2 | browser | browser/signin.spec.js | 005 AC-1 \| a signed-out visitor sees the storefront with a sign-in link and no form |
| 005 FR-3 | browser | browser/signin.spec.js | 005 AC-1 \| a signed-out visitor sees the storefront with a sign-in link and no form |
| 005 FR-3 | browser | browser/signin.spec.js | 005 AC-2 and AC-12 \| the header link opens the sign-in page without a reload, with Username focused |
| 005 FR-3 | component | frontend/shop/src/App.test.tsx | 005 FR-3 \| a click with a modifier key is left to the browser |
| 005 FR-4 | browser | browser/signin.spec.js | 005 AC-3 \| signing in on the sign-in page shows the storefront for a shopper and the back office for admin |
| 005 FR-4 | browser | browser/signin.spec.js | 005 AC-4 \| a wrong password stays on the sign-in page with the failure message |
| 005 FR-4 | browser | browser/signin.spec.js | 005 AC-14 \| an old message is gone on a later visit, and a page change starts at the top |
| 005 FR-4 | browser | browser/signin.spec.js | 005 AC-14 \| a sign-in that fails after the visitor left leaves no message for the next visit |
| 005 FR-5 | browser | browser/signin.spec.js | 005 AC-5 and AC-12 \| signing out leads to the sign-in page with Username focused |
| 005 FR-5 | browser | browser/signin.spec.js | 005 AC-6 \| another tab signing out sends this tab to the sign-in page with the session message |
| 005 FR-5 | browser | browser/signin.spec.js | 005 AC-6 \| another tab signing in as someone else sends this tab to the sign-in page with the session message |
| 005 FR-5 | browser | browser/signin.spec.js | 005 AC-14 \| an old message is gone on a later visit, and a page change starts at the top |
| 005 FR-5 | browser | browser/signin.spec.js | 005 AC-14 \| a sign-in that fails after the visitor left leaves no message for the next visit |
| 005 FR-5 | component | frontend/shop/src/App.test.tsx | 001 AC-9 \| a 403 on a top-up signs the tab out and keeps the top-up key for later |
| 005 FR-6 | browser | browser/signin.spec.js | 005 AC-7 \| a signed-in shopper who opens the sign-in page is sent to the storefront |
| 005 FR-7 | browser | browser/signin.spec.js | 005 AC-8 and AC-12 \| Back, Forward and reload show the right page, and sign-in replaces its history entry |
| 005 FR-7 | browser | browser/signin.spec.js | 005 AC-14 \| an old message is gone on a later visit, and a page change starts at the top |
| 005 FR-7 | browser | browser/signin.spec.js | 005 AC-14 \| a sign-in that fails after the visitor left leaves no message for the next visit |
| 005 FR-8 | browser | browser/signin.spec.js | 005 AC-9 \| the sign-in page loads only the shop's own script and stylesheet |
| 005 FR-8 | service | acceptance/src/test/java/reconciliation/acceptance/PagesIT.java | 005 AC-9 AC-13 the shop serves its page at /sign-in and nowhere new |
| 005 FR-8 | browser | browser/storefront.spec.js | 002 FR-1 \| signing out clears the catalog search |
| 005 FR-8 | browser | browser/i18n.spec.js | 003 AC-3 \| an unknown saved value or throwing storage shows Russian and the page stays usable |
| 005 FR-9 | browser | browser/signin.spec.js | 005 AC-2 and AC-12 \| the header link opens the sign-in page without a reload, with Username focused |
| 005 FR-9 | browser | browser/signin.spec.js | 005 AC-5 and AC-12 \| signing out leads to the sign-in page with Username focused |
| 005 FR-9 | browser | browser/signin.spec.js | 005 AC-8 and AC-12 \| Back, Forward and reload show the right page, and sign-in replaces its history entry |
| 005 FR-9 | browser | browser/signin.spec.js | 005 AC-12 \| a direct visit and an ended session (401) show the sign-in page with Username focused |
| 005 NFR-1 | command | shop/src/main/java/reconciliation/shop/ShopApplication.java | mvn verify, and git show 8380b6d -- shop/src/main, the only service change of spec 005, adds just the /sign-in page |
| 005 NFR-2 | command | browser/run-compose.mjs | npm run test:compose and mvn verify, then git diff of the 001 to 003 browser suites against the table in specs/005-sign-in-page/plan.md |
| 005 NFR-3 | browser | browser/signin.spec.js | 005 AC-10 \| the sign-in page fits a 375 px phone in English and Russian, with a focus ring on every control |
| 005 NFR-3 | browser | browser/signin.spec.js | 005 AC-10 \| at 375 px the header's sign-in link is on screen and reachable by keyboard, in English and Russian |
| 005 NFR-4 | browser | browser/signin.spec.js | 005 AC-9 \| the sign-in page loads only the shop's own script and stylesheet |
| 005 NFR-4 | service | acceptance/src/test/java/reconciliation/acceptance/PagesIT.java | 005 AC-9 AC-13 the shop serves its page at /sign-in and nowhere new |
| 005 AC-1 | browser | browser/signin.spec.js | 005 AC-1 \| a signed-out visitor sees the storefront with a sign-in link and no form |
| 005 AC-2 | browser | browser/signin.spec.js | 005 AC-2 and AC-12 \| the header link opens the sign-in page without a reload, with Username focused |
| 005 AC-2 | component | frontend/shop/src/App.test.tsx | 005 AC-2 AC-8 \| the header link opens the sign-in page, and Back shows the storefront |
| 005 AC-3 | browser | browser/signin.spec.js | 005 AC-3 \| signing in on the sign-in page shows the storefront for a shopper and the back office for admin |
| 005 AC-4 | browser | browser/signin.spec.js | 005 AC-4 \| a wrong password stays on the sign-in page with the failure message |
| 005 AC-5 | browser | browser/signin.spec.js | 005 AC-5 and AC-12 \| signing out leads to the sign-in page with Username focused |
| 005 AC-6 | browser | browser/signin.spec.js | 005 AC-6 \| another tab signing out sends this tab to the sign-in page with the session message |
| 005 AC-6 | browser | browser/signin.spec.js | 005 AC-6 \| another tab signing in as someone else sends this tab to the sign-in page with the session message |
| 005 AC-7 | browser | browser/signin.spec.js | 005 AC-7 \| a signed-in shopper who opens the sign-in page is sent to the storefront |
| 005 AC-8 | browser | browser/signin.spec.js | 005 AC-8 and AC-12 \| Back, Forward and reload show the right page, and sign-in replaces its history entry |
| 005 AC-8 | component | frontend/shop/src/App.test.tsx | 005 AC-2 AC-8 \| the header link opens the sign-in page, and Back shows the storefront |
| 005 AC-9 | browser | browser/signin.spec.js | 005 AC-9 \| the sign-in page loads only the shop's own script and stylesheet |
| 005 AC-9 | service | acceptance/src/test/java/reconciliation/acceptance/PagesIT.java | 005 AC-9 AC-13 the shop serves its page at /sign-in and nowhere new |
| 005 AC-10 | browser | browser/signin.spec.js | 005 AC-10 \| the sign-in page fits a 375 px phone in English and Russian, with a focus ring on every control |
| 005 AC-10 | browser | browser/signin.spec.js | 005 AC-10 \| at 375 px the header's sign-in link is on screen and reachable by keyboard, in English and Russian |
| 005 AC-11 | command | browser/run-compose.mjs | npm run test:compose and mvn verify, then git diff of the 001 to 003 browser suites against the table in specs/005-sign-in-page/plan.md |
| 005 AC-12 | browser | browser/signin.spec.js | 005 AC-2 and AC-12 \| the header link opens the sign-in page without a reload, with Username focused |
| 005 AC-12 | browser | browser/signin.spec.js | 005 AC-5 and AC-12 \| signing out leads to the sign-in page with Username focused |
| 005 AC-12 | browser | browser/signin.spec.js | 005 AC-8 and AC-12 \| Back, Forward and reload show the right page, and sign-in replaces its history entry |
| 005 AC-12 | browser | browser/signin.spec.js | 005 AC-12 \| a direct visit and an ended session (401) show the sign-in page with Username focused |
| 005 AC-13 | service | acceptance/src/test/java/reconciliation/acceptance/PagesIT.java | 005 AC-9 AC-13 the shop serves its page at /sign-in and nowhere new |
| 005 AC-14 | browser | browser/signin.spec.js | 005 AC-14 \| an old message is gone on a later visit, and a page change starts at the top |
| 005 AC-14 | browser | browser/signin.spec.js | 005 AC-14 \| a sign-in that fails after the visitor left leaves no message for the next visit |
