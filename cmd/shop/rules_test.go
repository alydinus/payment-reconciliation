package main

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// TestPostgreSQLRules covers rules outside the main acceptance flows. The
// reconciliation lock spans a whole database, so a separate one lets these
// scenarios, including a 30-second scheduler wait, run beside the others.
func TestPostgreSQLRules(t *testing.T) {
	base := os.Getenv("RECON_TEST_DATABASE_URL")
	if base == "" {
		t.Skip("set RECON_TEST_DATABASE_URL for real PostgreSQL rule tests")
	}
	t.Parallel()
	base = testDatabase(t, base)
	bin := buildOperator(t)
	for _, scenario := range []struct {
		name string
		run  func(*fixture)
	}{
		{"FR-1_FR-5_payment_intents", testPaymentIntents},
		{"NFR-1_credits_race_debit", testCreditsRaceDebit},
		{"NFR-1_append_only_ledger", testAppendOnlyLedger},
		{"NFR-4_sessions_and_origins", testSessionsAndOrigins},
		{"FR-2_deferred_and_contradictory_webhooks", testWebhookOutcomes},
		{"FR-4_run_reporting", testRunReporting},
		{"FR-4_bounded_run_list", testBoundedRunList},
		{"FR-3_scan_cursors", testScanCursors},
		{"NFR-2_interrupted_run", testInterruptedRun},
		{"FR-3_periodic_scan", testPeriodicScan},
	} {
		t.Run(scenario.name, func(t *testing.T) { scenario.run(makeFixture(t, base, bin)) })
	}
}

func testDatabase(t *testing.T, base string) string {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	root, err := pgxpool.New(ctx, base)
	if err != nil {
		t.Fatal("invalid test database configuration")
	}
	t.Cleanup(root.Close)
	name := "recon_test_" + strings.ReplaceAll(testUUID(), "-", "")
	if _, err := root.Exec(ctx, "CREATE DATABASE "+name); err != nil {
		t.Fatal("cannot create isolated database", err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if _, err := root.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)"); err != nil {
			t.Error("could not remove isolated database", err)
		}
	})
	if !strings.Contains(base, "://") {
		return base + " dbname=" + name
	}
	u, err := url.Parse(base)
	if err != nil {
		t.Fatal("invalid connection URL")
	}
	u.Path = "/" + name
	return u.String()
}

func (f *fixture) count(query string, args ...any) int {
	f.t.Helper()
	var n int
	if err := f.db.QueryRow(context.Background(), query, args...).Scan(&n); err != nil {
		f.t.Fatal(err)
	}
	return n
}

func (f *fixture) balance(want int64) {
	f.t.Helper()
	if got := f.account(f.shopper).BalanceCents; got != want {
		f.t.Fatalf("balance %d, want %d", got, want)
	}
}

// missed confirms a new top-up without notifying the shop.
func (f *fixture) missed(amount int64) payment {
	f.t.Helper()
	row := f.topUp(amount, testUUID(), 201)
	f.finalize(row.ID, "confirmed", "withheld")
	return f.queryPayment(row.ID)
}

func (f *fixture) editPages(edit func(page map[string]any)) func() {
	return f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
		recorder := httptest.NewRecorder()
		next.ServeHTTP(recorder, r)
		var page map[string]any
		if recorder.Code != 200 || json.Unmarshal(recorder.Body.Bytes(), &page) != nil {
			w.WriteHeader(500)
			return
		}
		edit(page)
		w.Write(payload(page))
	})
}

func expectError(t *testing.T, result httpResult, status int, code string) {
	t.Helper()
	var body struct{ Error string }
	expect(t, result, status, &body)
	if body.Error != code {
		t.Fatalf("expected error %q, got %q", code, body.Error)
	}
}

func testPaymentIntents(f *fixture) {
	t := f.t
	f.modeManual()
	for _, limit := range []int64{1, 1_000_000} {
		f.topUp(limit, testUUID(), 201)
	}

	rejected := testUUID()
	expectError(t, f.pay(f.shopper, firstOrder, rejected), 409, "insufficient_funds")
	f.credit(20000)
	expectError(t, f.pay(f.shopper, firstOrder, rejected), 409, "insufficient_funds")
	f.balance(20000)

	key := testUUID()
	replies := make([]httpResult, 10)
	concurrently(len(replies), func(i int) { replies[i] = f.pay(f.shopper, firstOrder, key) })
	ids := map[string]bool{}
	for _, reply := range replies {
		var paid attempt
		expect(t, reply, 200, &paid)
		ids[paid.ID] = true
	}
	if len(ids) != 1 {
		t.Fatalf("one intent produced %d attempts", len(ids))
	}
	f.balance(12000)

	expectError(t, f.pay(f.shopper, secondOrder, key), 409, "key_conflict")
	f.balance(12000)
	if n := f.count("SELECT count(*) FROM orders WHERE id=$1 AND status='unpaid'", secondOrder); n != 1 {
		t.Fatal("reused key paid another order")
	}

	key = testUUID()
	concurrently(len(replies), func(i int) {
		replies[i] = send(f.shopper, "POST", f.shopURL()+"/api/top-ups", []byte(`{"amountCents":500}`), map[string]string{"Idempotency-Key": key})
	})
	ids = map[string]bool{}
	for _, reply := range replies {
		var row topUp
		if reply.err != nil || reply.code < 200 || reply.code >= 300 || json.Unmarshal(reply.body, &row) != nil {
			t.Fatalf("concurrent start failed: %d %s (%v)", reply.code, reply.body, reply.err)
		}
		ids[row.ID] = true
	}
	if n := f.count("SELECT count(*) FROM top_ups WHERE intent_key=$1", key); n != 1 || len(ids) != 1 {
		t.Fatalf("one intent created %d top-ups and returned %d references", n, len(ids))
	}
}

func testCreditsRaceDebit(f *fixture) {
	f.modeManual()
	f.credit(8000)
	events := make([]payment, 20)
	for i := range events {
		events[i] = f.missed(100)
	}
	credits := make([]httpResult, len(events))
	var debit httpResult
	concurrently(len(events)+1, func(i int) {
		if i == len(events) {
			debit = f.pay(f.shopper, firstOrder, testUUID())
			return
		}
		credits[i] = f.deliver(f.shopper, signedEvent{events[i], testUUID()}, time.Now(), true)
	})
	expect(f.t, debit, 200, nil)
	for _, reply := range credits {
		expect(f.t, reply, 204, nil)
	}
	f.balance(2000)
}

func testAppendOnlyLedger(f *fixture) {
	f.modeManual()
	f.credit(100)
	for _, statement := range []string{"UPDATE entries SET delta_cents=200", "DELETE FROM entries", "TRUNCATE entries"} {
		if _, err := f.db.Exec(context.Background(), statement); err == nil || !strings.Contains(err.Error(), "append-only") {
			f.t.Fatalf("%s: expected append-only rejection, got %v", statement, err)
		}
	}
	f.balance(100)
}

func testSessionsAndOrigins(f *fixture) {
	t := f.t
	f.modeManual()
	visit := func(expiry time.Time, secret string) httpResult {
		value := fmt.Sprintf("shopper.%d", expiry.Unix())
		signer := &shop{secret: []byte(secret)}
		return send(http.DefaultClient, "GET", f.shopURL()+"/api/account", nil, map[string]string{
			"Cookie": "shop_session=" + value + "." + hex.EncodeToString(signer.digest("shop-session:"+value)),
		})
	}
	later := time.Now().Add(time.Hour)
	expect(t, visit(later, testSecret), 200, nil)
	expect(t, visit(later, "untrusted-test-key"), 401, nil)
	expect(t, visit(time.Now().Add(-time.Second), testSecret), 401, nil)
	expect(t, send(http.DefaultClient, "GET", f.shopURL()+"/api/account", nil, nil), 401, nil)

	leaving := f.login(f.shopURL(), "shopper", 200)
	expect(t, send(leaving, "GET", f.shopURL()+"/api/account", nil, nil), 200, nil)
	expect(t, send(leaving, "POST", f.shopURL()+"/logout", nil, nil), 204, nil)
	expect(t, send(leaving, "GET", f.shopURL()+"/api/account", nil, nil), 401, nil)

	start := func(origin string) httpResult {
		return send(f.shopper, "POST", f.shopURL()+"/api/top-ups", []byte(`{"amountCents":500}`),
			map[string]string{"Idempotency-Key": testUUID(), "Origin": origin})
	}
	expect(t, start("https://other.example"), 403, nil)
	if len(f.account(f.shopper).TopUps) != 0 {
		t.Fatal("cross-origin request started a payment")
	}
	expect(t, start(f.shopURL()), 201, nil)

	p := f.missed(100)
	expect(t, f.deliver(f.shopper, signedEvent{p, testUUID()}, time.Now().Add(6*time.Minute), true), 401, nil)
	f.balance(0)
}

func testWebhookOutcomes(f *fixture) {
	t := f.t
	f.modeManual()
	// The operator accepts the payment, but its reply never reaches the shop.
	restore := f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
		if r.Method == "PUT" {
			next.ServeHTTP(httptest.NewRecorder(), r)
			w.WriteHeader(503)
			return
		}
		next.ServeHTTP(w, r)
	})
	row := f.topUp(700, testUUID(), 202)
	f.finalize(row.ID, "confirmed", "withheld")
	p := f.queryPayment(row.ID)
	expect(t, f.deliver(f.shopper, signedEvent{p, testUUID()}, time.Now(), true), 503, nil)
	f.balance(0)
	restore()
	await(t, 15*time.Second, "registration retry", func() bool {
		return f.count("SELECT count(*) FROM top_ups WHERE operator_id IS NOT NULL") == 1
	})
	expect(t, f.deliver(f.shopper, signedEvent{p, testUUID()}, time.Now(), true), 204, nil)
	f.balance(700)

	p.Status = "failed"
	expectError(t, f.deliver(f.shopper, signedEvent{p, testUUID()}, time.Now(), true), 409, "terminal_conflict")
	if n := f.count(`SELECT count(*) FROM discrepancies WHERE run_id IS NULL AND shop_ref=$1
		AND payment_id=$2 AND reason='terminal_conflict'`, p.ShopRef, p.PaymentID); n != 1 {
		t.Fatalf("contradictory notification recorded %d times", n)
	}
	var view struct {
		NotificationIssues []struct {
			ShopRef, PaymentID, Reason string
			CreatedAt                  time.Time
		}
	}
	expect(t, send(f.admin, "GET", f.shopURL()+"/api/reconciliations", nil, nil), 200, &view)
	if len(view.NotificationIssues) != 1 || view.NotificationIssues[0].ShopRef != p.ShopRef ||
		view.NotificationIssues[0].PaymentID != p.PaymentID || view.NotificationIssues[0].Reason != "terminal_conflict" ||
		view.NotificationIssues[0].CreatedAt.IsZero() {
		t.Fatalf("operator cannot see the contradictory notification: %+v", view)
	}
	f.balance(700)
}

func testRunReporting(f *fixture) {
	t := f.t
	f.modeManual()
	f.credit(100)
	if run := f.run(); run.Status != "completed" || run.Scanned != 1 || run.Duplicates != 1 {
		t.Fatalf("processed credit not reported as a duplicate: %+v", run)
	}
	restore := f.editPages(func(page map[string]any) {
		page["payments"].([]any)[0].(map[string]any)["amountCents"] = 101
	})
	run := f.run()
	restore()
	if run.Status != "completed_with_issues" || len(run.Discrepancies) != 1 || run.Discrepancies[0].Reason != "amount_mismatch" {
		t.Fatalf("discrepancy not reflected in run status: %+v", run)
	}
}

func testBoundedRunList(f *fixture) {
	t := f.t
	f.modeManual()
	f.missed(100)
	recovery := f.run()
	var problem string
	if err := f.db.QueryRow(context.Background(), `INSERT INTO runs(status,error_code,started_at,finished_at)
		VALUES ('failed','scan_timeout',now()-interval '1 hour',now()-interval '1 hour') RETURNING id`).Scan(&problem); err != nil {
		t.Fatal(err)
	}
	// Quiet scheduled runs follow, as they would every 30 seconds.
	f.sql(`INSERT INTO runs(status,started_at,finished_at) SELECT 'completed',at,at
		FROM (SELECT now()+g*interval '30 seconds' AS at FROM generate_series(1,200) g) quiet`)
	var list struct {
		TotalRuns int
		Runs      []struct {
			ID        string
			StartedAt time.Time
			Recovered []ledgerView
		}
	}
	expect(t, send(f.admin, "GET", f.shopURL()+"/api/reconciliations", nil, nil), 200, &list)
	if len(list.Runs) != 22 || list.TotalRuns != 202 {
		t.Fatalf("listed %d of %d runs, want 22 of 202", len(list.Runs), list.TotalRuns)
	}
	for i := 1; i < len(list.Runs); i++ {
		if list.Runs[i].StartedAt.After(list.Runs[i-1].StartedAt) {
			t.Fatal("runs are not newest first")
		}
	}
	if kept := list.Runs[20]; kept.ID != recovery.ID || len(kept.Recovered) != 1 {
		t.Fatalf("quiet runs displaced the recovery: %+v", kept)
	}
	if kept := list.Runs[21]; kept.ID != problem {
		t.Fatalf("quiet runs displaced the failure: %+v", kept)
	}
}

func testScanCursors(f *fixture) {
	t := f.t
	f.modeManual()
	p := f.missed(100)
	restore := f.editPages(func(page map[string]any) { page["next"], page["upper"] = 1, 1 })
	run := f.run()
	restore()
	if run.Status != "failed" || run.Error != "invalid_cursor" {
		t.Fatalf("cursor without progress was accepted: %+v", run)
	}

	f.credit(200)
	f.sql(`INSERT INTO scan_progress(cursor_value,upper_bound) VALUES (7,9)
		ON CONFLICT (singleton) DO UPDATE SET cursor_value=7,upper_bound=9`)
	restore = f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
		if r.URL.Query().Get("after") == "7" {
			w.WriteHeader(400)
			return
		}
		next.ServeHTTP(w, r)
	})
	defer restore()
	run = f.run()
	if run.Status != "completed" || run.Scanned != 2 || f.count("SELECT count(*) FROM scan_progress") != 0 {
		t.Fatalf("rejected cursor did not restart from page one: %+v", run)
	}
	if n := f.count("SELECT count(*) FROM entries WHERE top_up_id=$1", p.ShopRef); n != 1 {
		t.Fatalf("missed payment has %d credits", n)
	}
	f.balance(300)
}

func testInterruptedRun(f *fixture) {
	t := f.t
	f.modeManual()
	f.missed(100)
	entered := make(chan struct{}, 1)
	restore := f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
		if r.Method != "GET" {
			next.ServeHTTP(w, r)
			return
		}
		select {
		case entered <- struct{}{}:
		default:
		}
		<-r.Context().Done()
	})
	var cut runView
	expect(t, f.startRun(), 202, &cut)
	select {
	case <-entered:
	case <-time.After(5 * time.Second):
		t.Fatal("scan did not reach the operator")
	}
	f.shopProc.stop()
	restore()
	f.startShop(false)
	if next := f.run(); next.Status != "completed" || len(next.Recovered) != 1 {
		t.Fatalf("run after a crash: %+v", next)
	}
	expect(t, send(f.admin, "GET", f.shopURL()+"/api/reconciliations/"+cut.ID, nil, nil), 200, &cut)
	if cut.Status != "interrupted" || cut.Error != "interrupted" || len(cut.Recovered) != 0 {
		t.Fatalf("crashed run not marked interrupted: %+v", cut)
	}
	f.balance(100)
}

func testPeriodicScan(f *fixture) {
	f.modeManual()
	f.shopProc.stop()
	f.startShop(true)
	await(f.t, 10*time.Second, "startup run", func() bool {
		return f.count("SELECT count(*) FROM runs WHERE status='completed'") == 1
	})
	// The startup scan is over, so only the timer can find this payment.
	p := f.missed(100)
	await(f.t, 45*time.Second, "periodic recovery", func() bool {
		return f.count("SELECT count(*) FROM entries WHERE top_up_id=$1 AND source='reconciliation'", p.ShopRef) == 1
	})
	f.balance(100)
}
