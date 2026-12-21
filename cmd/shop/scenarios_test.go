package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync/atomic"
	"time"
)

func testTopUpLifecycle(f *fixture) {
	t := f.t
	for _, bad := range []string{`{"amountCents":0}`, `{"amountCents":-1}`, `{"amountCents":"bad"}`, `{"amountCents":1000001}`, `{"amountCents":0.01}`} {
		expect(t, send(f.shopper, "POST", f.shopURL()+"/api/top-ups", []byte(bad), map[string]string{"Idempotency-Key": testUUID()}), 400, nil)
	}
	if len(f.account(f.shopper).TopUps) != 0 {
		t.Fatal("invalid requests created top-ups")
	}
	row := f.topUp(10000, testUUID(), 201)
	before := f.account(f.shopper)
	if row.Status != "pending" || before.TopUps[0].Status != "pending" || before.BalanceCents != 0 {
		t.Fatal("expected pending with zero balance")
	}
	await(t, 5*time.Second, "automatic confirmation", func() bool { return f.account(f.shopper).BalanceCents == 10000 })
	v := f.account(f.shopper)
	if len(v.Entries) != 1 || v.Entries[0].Source != "notification" || v.TopUps[0].Status != "confirmed" {
		t.Fatalf("unexpected confirmation %+v", v)
	}
	p := f.queryPayment(row.ID)
	if elapsed := v.Entries[0].CreatedAt.Sub(p.UpdatedAt); elapsed > 2*time.Second || elapsed < 0 {
		t.Fatalf("credit latency %v", elapsed)
	}
	f.modeManual()
	failed := f.topUp(100, testUUID(), 201)
	f.finalize(failed.ID, "failed", "immediate")
	await(t, 4*time.Second, "failed status", func() bool {
		v := f.account(f.shopper)
		return v.TopUps[0].ID == failed.ID && v.TopUps[0].Status == "failed"
	})
	if v := f.account(f.shopper); len(v.Entries) != 1 || v.BalanceCents != 10000 {
		t.Fatal("failed top-up affected wallet")
	}
}

func testRestartRecovery(f *fixture) {
	f.modeManual()
	row := f.topUp(413, testUUID(), 201)
	f.shopProc.stop()
	f.finalize(row.ID, "confirmed", "dropped")
	started := time.Now()
	f.startShop(true)
	await(f.t, 60*time.Second, "recovery after restart", func() bool { return f.account(f.shopper).BalanceCents == 413 })
	var view struct{ Runs []runView }
	expect(f.t, send(f.admin, "GET", f.shopURL()+"/api/reconciliations", nil, nil), 200, &view)
	if len(view.Runs) != 1 {
		f.t.Fatalf("expected one startup run, got %+v", view)
	}
	run := f.waitRun(view.Runs[0].ID)
	if len(run.Recovered) != 1 || run.Recovered[0].TopUpID != row.ID ||
		run.Recovered[0].DeltaCents != 413 || run.Recovered[0].CreatedAt.IsZero() || run.Recovered[0].RunID != run.ID {
		f.t.Fatalf("invalid restart recovery: %+v", run)
	}
	f.t.Logf("automatic recovery after restart took %v", time.Since(started))
}

func testDeduplication(f *fixture) {
	t := f.t
	f.modeManual()
	normal := f.topUp(200, testUUID(), 201)
	f.finalize(normal.ID, "confirmed", "immediate")
	await(t, 4*time.Second, "normal notification", func() bool { return f.account(f.shopper).BalanceCents == 200 })
	missed := f.topUp(300, testUUID(), 201)
	f.finalize(missed.ID, "confirmed", "withheld")
	first, second := f.run(), f.run()
	if len(first.Recovered) != 1 || first.Recovered[0].TopUpID != missed.ID || len(second.Recovered) != 0 {
		t.Fatalf("recovered twice or wrong credit: %+v %+v", first, second)
	}
	for attempt := range 2 {
		f.finalize(missed.ID, "", "replay")
		await(t, 4*time.Second, "operator replay acknowledgement", func() bool {
			var count int
			err := f.operatorDB.QueryRow(context.Background(), "SELECT count(*) FROM operator_events e JOIN operator_payments p ON p.payment_id=e.payment_id WHERE p.shop_ref=$1 AND e.state='delivered'", missed.ID).Scan(&count)
			return err == nil && count == attempt+1
		})
	}
	v := f.account(f.shopper)
	if v.BalanceCents != 500 || len(v.Entries) != 2 || v.Entries[0].RunID != first.ID || v.Entries[1].Source != "notification" {
		t.Fatalf("replay changed source: %+v", v)
	}

	ctx := context.Background()
	lock, err := f.db.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Release()
	if _, err = lock.Exec(ctx, "SELECT pg_advisory_lock($1)", reconciliationLock); err != nil {
		t.Fatal(err)
	}
	var busy map[string]string
	expect(t, f.startRun(), 409, &busy)
	if busy["id"] != "" || busy["error"] != "run_busy" {
		t.Fatalf("lock before publishing run: %v", busy)
	}
	if _, err = lock.Exec(ctx, "SELECT pg_advisory_unlock($1)", reconciliationLock); err != nil {
		t.Fatal(err)
	}

	row := f.topUp(555, testUUID(), 201)
	f.finalize(row.ID, "confirmed", "withheld")
	p := f.queryPayment(row.ID)
	entered, release := make(chan struct{}), make(chan struct{})
	defer func() {
		select {
		case <-release:
		default:
			close(release)
		}
	}()
	stop := f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
		if r.Method == "GET" && r.URL.Path == "/payments" {
			select {
			case <-entered:
			default:
				close(entered)
			}
			select {
			case <-release:
			case <-r.Context().Done():
				return
			}
		}
		next.ServeHTTP(w, r)
	})
	defer stop()
	var started runView
	expect(t, f.startRun(), 202, &started)
	select {
	case <-entered:
	case <-time.After(3 * time.Second):
		t.Fatal("scan did not reach listing")
	}
	expect(t, f.startRun(), 409, &busy)
	if busy["id"] != started.ID {
		t.Fatalf("active run unavailable: %v", busy)
	}
	replies := make([]httpResult, 4)
	concurrently(len(replies)+1, func(i int) {
		if i == len(replies) {
			close(release)
			return
		}
		replies[i] = f.deliver(f.shopper, signedEvent{p, testUUID()}, time.Now(), true)
	})
	for _, reply := range replies {
		expect(t, reply, 204, nil)
	}
	run := f.waitRun(started.ID)
	v = f.account(f.shopper)
	credit := v.Entries[0]
	if len(v.Entries) != 3 || v.BalanceCents != 1055 || credit.TopUpID != row.ID ||
		(credit.Source == "notification" && len(run.Recovered) != 0) ||
		(credit.Source == "reconciliation" && (len(run.Recovered) != 1 || credit.RunID != run.ID)) {
		t.Fatalf("race history does not match winner: %+v %+v", v, run)
	}
}

func (f *fixture) credit(amount int64) {
	f.t.Helper()
	row := f.topUp(amount, testUUID(), 201)
	f.finalize(row.ID, "confirmed", "withheld")
	expect(f.t, f.deliver(f.shopper, signedEvent{f.queryPayment(row.ID), testUUID()}, time.Now(), true), 204, nil)
}

func testOrderRaces(f *fixture) {
	t := f.t
	f.modeManual()
	peer := f.login(f.shopURL(), "shopper", 200)
	clients := []*http.Client{f.shopper, peer}
	for race := range 50 {
		orders := []string{testUUID(), testUUID()}
		f.sql("INSERT INTO orders(id,shopper_id,price_cents) VALUES ($1,'shopper',8000),($2,'shopper',8000)", orders[0], orders[1])
		amount := int64(8000)
		if race == 0 {
			amount = 10000
		}
		f.credit(amount)
		if f.account(f.shopper).BalanceCents != 10000 {
			t.Fatal("invalid race opening balance")
		}
		replies := make([]httpResult, 2)
		concurrently(2, func(i int) { replies[i] = f.pay(clients[i], orders[i], testUUID()) })
		winner := 0
		if replies[1].code == 200 {
			winner = 1
		}
		var paid, rejected attempt
		expect(t, replies[winner], 200, &paid)
		expect(t, replies[1-winner], 409, &rejected)
		if paid.Status != "paid" || rejected.Error != "insufficient_funds" {
			t.Fatalf("race %d: %+v %+v", race, paid, rejected)
		}
		view := f.account(f.shopper)
		states := map[string]string{}
		for _, o := range view.Orders {
			states[o.ID] = o.Status
		}
		count := 0
		for _, e := range view.Entries {
			if e.OrderID == orders[winner] && e.DeltaCents == -8000 {
				count++
			}
			if e.OrderID == orders[1-winner] {
				t.Fatal("unpaid order was charged")
			}
		}
		var stored int
		if err := f.db.QueryRow(context.Background(), `SELECT count(*) FROM attempts WHERE order_id IN ($1,$2)`, orders[0], orders[1]).Scan(&stored); err != nil {
			t.Fatal(err)
		}
		if count != 1 || stored != 2 || len(view.Attempts) != (race+1)*2 || view.BalanceCents != 2000 || states[orders[winner]] != "paid" || states[orders[1-winner]] != "unpaid" {
			t.Fatalf("incorrect race %d result: balance=%d debit count=%d states=%v", race, view.BalanceCents, count, states)
		}
		if race == 0 {
			t.Logf("race 1 winner order=%s HTTP 200, rejected order=%s HTTP 409 insufficient_funds, wallet=2000, race debits=1", orders[winner], orders[1-winner])
		}
	}
	t.Log("50/50 races: one successful debit, one insufficient-funds rejection, 2000 cents remaining")

	var insufficient attempt
	expect(t, f.pay(f.shopper, firstOrder, testUUID()), 409, &insufficient)
	if insufficient.Error != "insufficient_funds" {
		t.Fatal(insufficient)
	}
	f.credit(6000)
	key := testUUID()
	// Only the proxy checks the committed success; the original client receives a
	// broken connection and must retry with the same intent.
	lost := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		committed := f.pay(peer, firstOrder, key)
		if committed.code != 200 {
			w.WriteHeader(committed.code)
			return
		}
		conn, _, err := w.(http.Hijacker).Hijack()
		if err == nil {
			conn.Close()
		}
	}))
	defer lost.Close()
	if reply := send(f.shopper, "POST", lost.URL, nil, nil); reply.err == nil {
		t.Fatalf("expected lost HTTP response: %+v", reply)
	}
	var paid attempt
	expect(t, f.pay(f.shopper, firstOrder, key), 200, &paid)
	var again attempt
	expect(t, f.pay(f.shopper, firstOrder, key), 200, &again)
	if again.ID != paid.ID || paid.Status != "paid" {
		t.Fatal("attempt replay changed response")
	}
	var already attempt
	expect(t, f.pay(f.shopper, firstOrder, testUUID()), 409, &already)
	if already.Error != "already_paid" {
		t.Fatal(already)
	}
	view := f.account(f.shopper)
	if view.BalanceCents != 0 || view.Entries[0].DeltaCents != -8000 || view.Entries[1].DeltaCents != 6000 {
		t.Fatal("history does not contain replenishment and retry")
	}
	for _, want := range []string{paid.ID, insufficient.ID} {
		found := false
		for _, got := range view.Attempts {
			found = found || got.ID == want
		}
		if !found {
			t.Fatalf("history missing attempt %s", want)
		}
	}
	f.credit(8000)
	var replies [2]httpResult
	keys := []string{testUUID(), testUUID()}
	concurrently(2, func(i int) { replies[i] = f.pay(clients[i], secondOrder, keys[i]) })
	winner := 0
	if replies[1].code == 200 {
		winner = 1
	}
	expect(t, replies[winner], 200, &paid)
	expect(t, replies[1-winner], 409, &already)
	if already.Error != "already_paid" || f.account(f.shopper).BalanceCents != 0 {
		t.Fatal("same-order race violated invariant")
	}
}

func testUntrustedEvidence(f *fixture) {
	t := f.t
	f.modeManual()
	row := f.topUp(101, testUUID(), 201)
	good := f.queryPayment(row.ID)
	good.Status = "confirmed"
	for _, test := range []struct {
		valid bool
		age   time.Duration
	}{{false, 0}, {true, 6 * time.Minute}} {
		expect(t, f.deliver(f.shopper, signedEvent{good, testUUID()}, time.Now().Add(-test.age), test.valid), 401, nil)
	}
	mutations := []func(*payment){
		func(p *payment) { p.ShopRef = testUUID() },
		func(p *payment) { p.ShopRef = "malformed\x00ref" },
		func(p *payment) { p.PaymentID = testUUID() },
		func(p *payment) { p.ShopperRef = shopperRef("other") },
		func(p *payment) { p.AmountCents++ },
		func(p *payment) { p.Currency = "EUR" },
	}
	for _, mutate := range mutations {
		bad := good
		mutate(&bad)
		expect(t, f.deliver(f.shopper, signedEvent{bad, testUUID()}, time.Now(), true), 409, nil)
	}
	expect(t, f.pay(f.other, firstOrder, testUUID()), 404, nil)
	expect(t, f.pay(f.shopper, otherOrder, testUUID()), 404, nil)
	expect(t, send(f.shopper, "POST", f.shopURL()+"/api/reconciliations", nil, nil), 403, nil)
	expect(t, send(f.admin, "GET", f.shopURL()+"/api/account", nil, nil), 403, nil)
	expect(t, send(f.shopper, "GET", f.operatorURL+"/demo/payments", nil, nil), 401, nil)
	if v := f.account(f.other); len(v.TopUps) != 0 || len(v.Orders) != 1 || v.Orders[0].ID != otherOrder {
		t.Fatalf("other account data: %+v", v)
	}
	if v := f.account(f.shopper); v.BalanceCents != 0 || v.TopUps[0].Status != "pending" {
		t.Fatalf("untrusted credit accepted: %+v", v)
	}
	f.finalize(row.ID, "confirmed", "withheld")
	expect(t, f.deliver(f.shopper, signedEvent{good, testUUID()}, time.Now(), true), 204, nil)
	failed := f.topUp(105, testUUID(), 201)
	f.finalize(failed.ID, "failed", "withheld")
	fp := f.queryPayment(failed.ID)
	expect(t, f.deliver(f.shopper, signedEvent{fp, testUUID()}, time.Now(), true), 204, nil)
	opposite := []payment{good, fp}
	opposite[0].Status, opposite[1].Status = "failed", "confirmed"
	for _, p := range opposite {
		expect(t, f.deliver(f.shopper, signedEvent{p, testUUID()}, time.Now(), true), 409, nil)
		p.Status = "pending"
		expect(t, f.deliver(f.shopper, signedEvent{p, testUUID()}, time.Now(), true), 204, nil)
	}
	for _, state := range []string{"bad_amount", "stale", "contradiction"} {
		remove := f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
			recorder := httptest.NewRecorder()
			next.ServeHTTP(recorder, r)
			var page struct {
				Payments    []payment
				Next, Upper int64
			}
			if recorder.Code != 200 || json.Unmarshal(recorder.Body.Bytes(), &page) != nil {
				w.WriteHeader(500)
				return
			}
			for i := range page.Payments {
				p := &page.Payments[i]
				switch state {
				case "bad_amount":
					p.AmountCents++
				case "stale":
					p.Status = "pending"
				case "contradiction":
					if p.Status == "confirmed" {
						p.Status = "failed"
					} else {
						p.Status = "confirmed"
					}
				}
			}
			w.Write(payload(map[string]any{"payments": page.Payments, "next": page.Next, "upper": page.Upper}))
		})
		run := f.run()
		remove()
		wanted := 2
		if state == "stale" {
			wanted = 0
		}
		if len(run.Discrepancies) != wanted || len(run.Recovered) != 0 {
			t.Fatalf("%s scan: %+v", state, run)
		}
	}
	v := f.account(f.shopper)
	if v.BalanceCents != 101 || len(v.Entries) != 1 || v.TopUps[0].Status != "failed" || v.TopUps[1].Status != "confirmed" {
		t.Fatalf("terminal states changed: %+v", v)
	}
}

func testFailedPage(f *fixture) {
	t := f.t
	f.modeManual()
	var rows []topUp
	for range 105 {
		rows = append(rows, f.topUp(100, testUUID(), 201))
	}
	f.finalize(rows[1].ID, "confirmed", "withheld")
	f.finalize(rows[104].ID, "confirmed", "withheld")
	fix := f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
		if r.Method == "GET" && r.URL.Query().Get("after") == "50" {
			w.WriteHeader(503)
			return
		}
		recorder := httptest.NewRecorder()
		next.ServeHTTP(recorder, r)
		var page struct {
			Payments []payment `json:"payments"`
			Next     int64     `json:"next"`
			Upper    int64     `json:"upper"`
		}
		if recorder.Code != 200 || json.Unmarshal(recorder.Body.Bytes(), &page) != nil || len(page.Payments) < 2 {
			w.WriteHeader(500)
			return
		}
		page.Payments[0].ShopRef = "malformed\x00ref"
		w.Write(payload(page))
	})
	failed := f.run()
	fix()
	if failed.Status != "failed" || failed.Error == "" || failed.Scanned != 50 || len(failed.Discrepancies) != 1 || len(failed.Recovered) != 1 || failed.Recovered[0].TopUpID != rows[1].ID {
		t.Fatalf("partial result not preserved: %+v", failed)
	}
	f.finalize(rows[0].ID, "confirmed", "withheld")
	var restarted atomic.Bool
	stop := f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
		if r.Method == "GET" && !restarted.Swap(true) && r.URL.Query().Get("after") != "50" {
			w.WriteHeader(500)
			return
		}
		next.ServeHTTP(w, r)
	})
	defer stop()
	recovered := f.run()
	if recovered.Status != "completed" || len(recovered.Recovered) != 2 || f.account(f.shopper).BalanceCents != 300 {
		t.Fatalf("retry did not recover early and late credits: %+v", recovered)
	}
}

func testBurst(f *fixture) {
	t := f.t
	f.modeManual()
	records := make([]payment, 100)
	for i := range records {
		row := f.topUp(100, testUUID(), 201)
		f.finalize(row.ID, "confirmed", "withheld")
		records[i] = f.queryPayment(row.ID)
	}
	time.Sleep(250 * time.Millisecond)
	for _, phase := range []string{"burst", "replay"} {
		times := make([]time.Duration, len(records))
		var retries, failures, exhausted atomic.Int32
		started := time.Now()
		concurrently(20, func(worker int) {
			client := &http.Client{Timeout: 5 * time.Second}
			for i := worker; i < len(records); i += 20 {
				begin := time.Now()
				event := signedEvent{records[i], testUUID()}
				for attempt := 0; attempt < 4; attempt++ {
					if attempt > 0 {
						retries.Add(1)
						time.Sleep(time.Duration(10<<attempt) * time.Millisecond)
					}
					reply := f.deliver(client, event, time.Now(), true)
					if reply.code == 204 && reply.err == nil {
						break
					}
					failures.Add(1)
					if attempt == 3 || (reply.err == nil && reply.code < 500) {
						exhausted.Add(1)
						break
					}
				}
				times[i] = time.Since(begin)
			}
		})
		sort.Slice(times, func(i, j int) bool { return times[i] < times[j] })
		t.Logf("%s: clients=20 deliveries=100 elapsed=%v p50=%v p95=%v max=%v errors=%d retries=%d exhausted=%d",
			phase, time.Since(started), times[49], times[94], times[99], failures.Load(), retries.Load(), exhausted.Load())
		if exhausted.Load() != 0 {
			t.Fatal("delivery exhausted retries")
		}
		v := f.account(f.shopper)
		if v.BalanceCents != 10000 || len(v.Entries) != 100 {
			t.Fatalf("%s balance=%d credits=%d", phase, v.BalanceCents, len(v.Entries))
		}
		for _, e := range v.Entries {
			if e.Source != "notification" || e.RunID != "" || e.DeltaCents != 100 {
				t.Fatalf("unexpected credit %+v", e)
			}
		}
	}
}

func testCommitBoundaries(f *fixture) {
	t := f.t
	f.modeManual()
	// Forward creation and discard the operator response before the shop can bind it.
	stop := f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
		if r.Method == "PUT" {
			recorder := httptest.NewRecorder()
			next.ServeHTTP(recorder, r)
			if recorder.Code < 200 || recorder.Code >= 300 {
				w.WriteHeader(recorder.Code)
				return
			}
			w.WriteHeader(503)
			return
		}
		next.ServeHTTP(w, r)
	})
	key := testUUID()
	row := f.topUp(707, key, 202)
	p := f.queryPayment(row.ID)
	f.shopProc.stop()
	stop()
	f.startShop(false)
	if replay := f.topUp(707, key, 200); replay.ID != row.ID || f.queryPayment(row.ID).PaymentID != p.PaymentID {
		t.Fatal("intent replay created a duplicate payment")
	}
	expect(t, send(f.shopper, "POST", f.shopURL()+"/api/top-ups", []byte(`{"amountCents":708}`), map[string]string{"Idempotency-Key": key}), 409, nil)
	f.finalize(row.ID, "confirmed", "withheld")
	p = f.queryPayment(row.ID)
	// Fail the final status write, after the ledger and wallet writes in the transaction.
	f.sql(`CREATE FUNCTION reject_credit_status() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN IF NEW.status='confirmed' THEN RAISE EXCEPTION 'injected credit fault'; END IF; RETURN NEW; END $$;
  CREATE TRIGGER reject_credit_status BEFORE UPDATE ON top_ups FOR EACH ROW EXECUTE FUNCTION reject_credit_status()`)
	before := f.run()
	if before.Status != "failed" || len(before.Recovered) != 0 {
		t.Fatalf("partial recovery recorded: %+v", before)
	}
	expect(t, f.deliver(f.shopper, signedEvent{p, testUUID()}, time.Now(), true), 503, nil)
	if v := f.account(f.shopper); v.BalanceCents != 0 || len(v.Entries) != 0 || v.TopUps[0].Status != "pending" {
		t.Fatalf("partial credit left behind: %+v", v)
	}
	// Use a second fault that blocks the same write until the process is killed.
	f.sql(`CREATE OR REPLACE FUNCTION reject_credit_status() RETURNS trigger LANGUAGE plpgsql AS $$
	BEGIN IF NEW.status='confirmed' THEN PERFORM pg_advisory_xact_lock(79100302); END IF; RETURN NEW; END $$`)
	lock, err := f.db.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer lock.Rollback(context.Background())
	if _, err := lock.Exec(context.Background(), "SELECT pg_advisory_xact_lock(79100302)"); err != nil {
		t.Fatal(err)
	}
	event := signedEvent{p, testUUID()}
	reply := make(chan httpResult, 1)
	go func() { reply <- f.deliver(f.shopper, event, time.Now(), true) }()
	await(t, 4*time.Second, "credit transaction to reach the blocked status update", func() bool {
		var blocked bool
		err := f.db.QueryRow(context.Background(), `SELECT EXISTS(SELECT 1 FROM pg_locks
			WHERE locktype='advisory' AND classid=0 AND objid=79100302 AND NOT granted)`).Scan(&blocked)
		return err == nil && blocked
	})
	f.shopProc.stop()
	if result := <-reply; result.err == nil {
		t.Fatalf("a killed process returned a credit response: %+v", result)
	}
	if err := lock.Rollback(context.Background()); err != nil {
		t.Fatal(err)
	}
	f.sql("DROP TRIGGER reject_credit_status ON top_ups")
	f.startShop(false)
	if v := f.account(f.shopper); v.BalanceCents != 0 || len(v.Entries) != 0 || v.TopUps[0].Status != "pending" {
		t.Fatalf("process interruption left a partial balance change: %+v", v)
	}
	lost := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reply := f.deliver(f.shopper, event, time.Now(), true)
		if reply.code != 204 {
			w.WriteHeader(reply.code)
			return
		}
		conn, _, err := w.(http.Hijacker).Hijack()
		if err == nil {
			conn.Close()
		}
	}))
	defer lost.Close()
	if reply := send(f.shopper, "POST", lost.URL, nil, nil); reply.err == nil {
		t.Fatal("credit acknowledgement was not interrupted")
	}
	f.shopProc.stop()
	f.startShop(false)
	expect(t, f.deliver(f.shopper, event, time.Now(), true), 204, nil)
	if v := f.account(f.shopper); v.BalanceCents != 707 || len(v.Entries) != 1 || v.Entries[0].RunID != "" || v.TopUps[0].Status != "confirmed" {
		t.Fatalf("incomplete credit: %+v", v)
	}
	var count int
	if err := f.operatorDB.QueryRow(context.Background(), "SELECT count(*) FROM operator_payments").Scan(&count); err != nil || count != 1 {
		t.Fatalf("operator payment count=%d (%v)", count, err)
	}
}

func testRegistrationIsolation(f *fixture) {
	t := f.t
	f.modeManual()
	var head, tail topUp
	for index := range 500 {
		tail = f.topUp(100, testUUID(), 201)
		if index == 0 {
			head = tail
		}
	}
	f.finalize(tail.ID, "confirmed", "dropped")
	var puts atomic.Int32
	stop := f.intercept(func(w http.ResponseWriter, r *http.Request, next http.Handler) {
		if r.Method == "PUT" && strings.HasPrefix(r.URL.Path, "/payments/") {
			puts.Add(1)
			_, _ = io.Copy(io.Discard, r.Body)
			select {
			case <-r.Context().Done():
			case <-time.After(3 * time.Second):
			}
			return
		}
		next.ServeHTTP(w, r)
	})
	defer stop()
	// Seed unrelated pending intents that are due immediately so both workers
	// compete with the startup scan while the listing endpoint remains healthy.
	f.sql(`INSERT INTO top_ups(shopper_id,intent_key,amount_cents)
   SELECT 'other',gen_random_uuid(),100 FROM generate_series(1,20)`)
	f.shopProc.stop()
	started := time.Now()
	f.startShop(true)
	await(t, 60*time.Second, "last page credit", func() bool { return f.account(f.shopper).BalanceCents == 100 })
	var list struct{ Runs []runView }
	expect(t, send(f.admin, "GET", f.shopURL()+"/api/reconciliations", nil, nil), 200, &list)
	run := f.waitRun(list.Runs[0].ID)
	var remaining int
	err := f.db.QueryRow(context.Background(), "SELECT count(*) FROM top_ups WHERE shopper_id='other' AND operator_id IS NULL").Scan(&remaining)
	if run.Status != "completed" || run.Scanned != 500 || len(run.Recovered) != 1 ||
		run.Recovered[0].TopUpID != tail.ID || remaining != 20 || err != nil || puts.Load() == 0 {
		t.Fatalf("registration failures interfered with listing: run=%+v remaining=%d PUTs=%d err=%v", run, remaining, puts.Load(), err)
	}
	t.Logf("scanned 500 records and recovered final credit in %v with %d failed registration requests started", time.Since(started), puts.Load())
	stop()
	await(t, 20*time.Second, "queued registrations retry", func() bool {
		err := f.db.QueryRow(context.Background(), "SELECT count(*) FROM top_ups WHERE shopper_id='other' AND operator_id IS NULL").Scan(&remaining)
		return err == nil && remaining == 0
	})

	// Run a manual scan against the same dataset. A lock on the last top-up
	// forces a scan deadline without slowing the operator pagination.
	f.shopProc.stop()
	f.startShop(false)
	late := f.topUp(100, testUUID(), 201)
	f.finalize(late.ID, "confirmed", "dropped")
	tx, err := f.db.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err = tx.Exec(context.Background(), "SELECT id FROM top_ups WHERE id=$1 FOR UPDATE", late.ID); err != nil {
		t.Fatal(err)
	}
	var current runView
	expect(t, f.startRun(), 202, &current)
	await(t, 5*time.Second, "checkpoint before deadline", func() bool {
		var cursor int
		err := f.db.QueryRow(context.Background(), "SELECT cursor_value FROM scan_progress").Scan(&cursor)
		return err == nil && cursor == 500
	})
	f.finalize(head.ID, "confirmed", "dropped")
	timedOut := f.waitRun(current.ID)
	if timedOut.Status != "failed" || timedOut.Error != "scan_timeout" || len(timedOut.Recovered) != 0 {
		t.Fatalf("deadline was not recorded: %+v", timedOut)
	}
	if err := tx.Rollback(context.Background()); err != nil {
		t.Fatal(err)
	}
	resumed := f.run()
	if resumed.Status != "completed" || len(resumed.Recovered) != 2 || resumed.Scanned != 542 || f.account(f.shopper).BalanceCents != 300 {
		t.Fatalf("deadline resume and fresh pass failed: %+v", resumed)
	}
}
