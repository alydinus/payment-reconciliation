package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// AC-9: service credentials and browser credentials are independent.
func TestAuthentication(t *testing.T) {
	op := &operator{token: "service", password: "admin-test", session: "session"}
	handler := op.routes()
	for _, path := range []string{"/payments", "/demo/payments"} {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 401 {
			t.Fatalf("%s returned %d", path, w.Code)
		}
	}
	for _, origin := range []string{"https://other.example", ""} {
		w := httptest.NewRecorder()
		req := httptest.NewRequest("POST", "/login", strings.NewReader(`{"username":"admin","password":"admin-test"}`))
		req.Header.Set("Origin", origin)
		handler.ServeHTTP(w, req)
		if origin != "" {
			if w.Code != 403 {
				t.Fatalf("cross-origin login returned %d", w.Code)
			}
			continue
		}
		cookies := w.Result().Cookies()
		if w.Code != 204 || len(cookies) != 1 || cookies[0].Name != "operator_session" || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteStrictMode {
			t.Fatal("operator login did not return the expected session cookie")
		}
	}
	// An invalid mode stops an accepted request before it needs the database.
	for origin, status := range map[string]int{"https://other.example": 403, "http://example.com": 400} {
		w := httptest.NewRecorder()
		req := httptest.NewRequest("POST", "/demo/mode", strings.NewReader(`{"mode":"invalid"}`))
		req.AddCookie(&http.Cookie{Name: "operator_session", Value: "session"})
		req.Header.Set("Origin", origin)
		handler.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("mode change from %s returned %d, want %d", origin, w.Code, status)
		}
	}
}

// AC-3, AC-4, AC-10, AC-12 and AC-14: exercise the operator independently of the shop.
func TestOperatorContract(t *testing.T) {
	url := os.Getenv("TEST_OPERATOR_DATABASE_URL")
	if url == "" {
		t.Skip("set TEST_OPERATOR_DATABASE_URL to run against PostgreSQL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal("invalid operator test database configuration")
	}
	root, err := pgxpool.NewWithConfig(ctx, cfg.Copy())
	if err != nil {
		t.Fatal("operator test database unavailable")
	}
	defer root.Close()
	name := "operator_test_" + strings.ReplaceAll(uuid(), "-", "")
	if _, err = root.Exec(ctx, "CREATE SCHEMA "+name); err != nil {
		t.Fatal(err)
	}
	defer root.Exec(context.Background(), "DROP SCHEMA "+name+" CASCADE")
	cfg.ConnConfig.RuntimeParams["search_path"] = name
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(ctx, schema); err != nil {
		t.Fatal(err)
	}

	received := make(chan notification, 1)
	shop := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		var n notification
		if err != nil || json.Unmarshal(body, &n) != nil || r.URL.Path != "/webhooks/operator" ||
			r.Header.Get("X-Signature") != sign("test-secret", r.Header.Get("X-Timestamp"), body) {
			w.WriteHeader(400)
			return
		}
		received <- n
		w.WriteHeader(204)
	}))
	defer shop.Close()
	op := &operator{db: db, token: "service", session: "session", secret: "test-secret", shopURL: shop.URL, client: shop.Client()}
	handler := op.routes()
	call := func(method, path string, payload any, status int) []byte {
		t.Helper()
		body, _ := json.Marshal(payload)
		req := httptest.NewRequest(method, path, bytes.NewReader(body))
		req.Header.Set("Authorization", "Bearer service")
		req.AddCookie(&http.Cookie{Name: "operator_session", Value: "session"})
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s %s: expected %d, got %d %s", method, path, status, w.Code, w.Body.String())
		}
		return w.Body.Bytes()
	}
	for _, mode := range []string{"auto", "manual"} {
		call("POST", "/demo/mode", map[string]string{"mode": mode}, 200)
		var view struct{ Mode string }
		if err = json.Unmarshal(call("GET", "/demo/payments", nil, 200), &view); err != nil || view.Mode != mode {
			t.Fatalf("controls report mode %q, want %q (%v)", view.Mode, mode, err)
		}
	}

	input := registration{ShopRef: uuid(), ShopperRef: uuid(), AmountCents: 100, Currency: "USD"}
	register := func(input registration, status int) payment {
		t.Helper()
		body := call("PUT", "/payments/"+input.ShopRef, input, status)
		var p payment
		if status < 400 && json.Unmarshal(body, &p) != nil {
			t.Fatal("invalid payment response")
		}
		return p
	}
	p := register(input, 201)
	if p.Status != "pending" || p.PaymentID == "" || register(input, 200).PaymentID != p.PaymentID {
		t.Fatal("pending registration did not replay")
	}
	changed := input
	changed.AmountCents++
	register(changed, 409)
	second := input
	second.ShopRef = uuid()
	register(second, 201)

	var firstPage, secondPage page
	if err = json.Unmarshal(call("GET", "/payments?limit=1", nil, 200), &firstPage); err != nil {
		t.Fatal(err)
	}
	if len(firstPage.Payments) != 1 || firstPage.Next != p.Sequence || firstPage.Upper <= p.Sequence {
		t.Fatalf("invalid first page: %+v", firstPage)
	}
	third := input
	third.ShopRef = uuid()
	register(third, 201)
	next := fmt.Sprintf("/payments?after=%d&upper=%d", firstPage.Next, firstPage.Upper)
	if err = json.Unmarshal(call("GET", next, nil, 200), &secondPage); err != nil {
		t.Fatal(err)
	}
	if len(secondPage.Payments) != 1 || secondPage.Next != 0 || secondPage.Payments[0].ShopRef != second.ShopRef {
		t.Fatalf("invalid second page: %+v", secondPage)
	}

	controls := func(ref, status, delivery string, code int) {
		call("POST", "/demo/payments/"+ref, map[string]string{"status": status, "delivery": delivery}, code)
	}
	controls(input.ShopRef, "confirmed", "withheld", 200)
	controls(second.ShopRef, "failed", "dropped", 200)
	controls(input.ShopRef, "failed", "immediate", 409)
	controls(second.ShopRef, "", "replay", 409)
	var queued int
	if err = db.QueryRow(ctx, "SELECT count(*) FROM operator_events WHERE state='queued'").Scan(&queued); err != nil || queued != 0 {
		t.Fatalf("unexpected jobs queued: %d (%v)", queued, err)
	}
	controls(input.ShopRef, "", "replay", 200)
	workerCtx, stop := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() { defer close(done); op.deliveryWorker(workerCtx) }()
	defer func() { stop(); <-done }()
	var original notification
	select {
	case original = <-received:
		if original.Status != "confirmed" || original.PaymentID != p.PaymentID || original.EventID == "" {
			t.Fatalf("unexpected notification: %+v", original)
		}
	case <-ctx.Done():
		t.Fatal("withheld notification did not arrive")
	}
	controls(input.ShopRef, "", "replay", 200)
	select {
	case replay := <-received:
		if replay.PaymentID != p.PaymentID || replay.EventID == original.EventID {
			t.Fatal("invalid replay")
		}
	case <-ctx.Done():
		t.Fatal("replayed notification did not arrive")
	}
	stop()
	<-done

	t.Run("AC-11 expired leases consume the delivery budget", func(t *testing.T) {
		controls(third.ShopRef, "confirmed", "immediate", 200)
		var eventID string
		for expected := 1; expected <= 4; expected++ {
			lease := uuid()
			claimed, attempt, err := op.claim(ctx, lease)
			if err != nil || claimed.ShopRef != third.ShopRef || attempt != expected || (expected > 1 && claimed.EventID != eventID) {
				t.Fatalf("claim %d returned id=%q reference=%q attempt=%d err=%v", expected, claimed.EventID, claimed.ShopRef, attempt, err)
			}
			eventID = claimed.EventID
			// Model a lost completion update by expiring the lease directly.
			if _, err := db.Exec(ctx, "UPDATE operator_events SET available_at=now() WHERE event_id=$1 AND lease_id=$2", eventID, lease); err != nil {
				t.Fatal(err)
			}
		}
		if _, _, err := op.claim(ctx, uuid()); !errors.Is(err, pgx.ErrNoRows) {
			t.Fatalf("fifth claim returned %v", err)
		}
		var state string
		var attempts int
		var leased bool
		err := db.QueryRow(ctx, "SELECT state,attempts,lease_id IS NOT NULL FROM operator_events WHERE event_id=$1", eventID).Scan(&state, &attempts, &leased)
		if err != nil || state != "exhausted" || attempts != 4 || leased {
			t.Fatalf("expired final lease left state=%q attempts=%d leased=%t err=%v", state, attempts, leased, err)
		}
	})

	// NFR-3: retry temporary failures at most three times and never retry a rejection.
	for _, test := range []struct {
		name     string
		replies  []int
		state    string
		attempts int
	}{
		{"temporary failure is retried until delivered", []int{503, 503, 204}, "delivered", 3},
		{"persistent failure stops after three retries", []int{503, 503, 503, 503, 204}, "exhausted", 4},
		{"rejection is not retried", []int{409, 204}, "exhausted", 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			var calls atomic.Int32
			target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(test.replies[min(int(calls.Add(1)), len(test.replies))-1])
			}))
			defer target.Close()
			sender := *op
			sender.shopURL, sender.client = target.URL, target.Client()
			next := input
			next.ShopRef = uuid()
			register(next, 201)
			controls(next.ShopRef, "confirmed", "immediate", 200)
			workerCtx, stop := context.WithCancel(ctx)
			done := make(chan struct{})
			go func() { defer close(done); sender.deliveryWorker(workerCtx) }()
			defer func() { stop(); <-done }()
			var state string
			var attempts int
			for state != "delivered" && state != "exhausted" {
				if err := db.QueryRow(ctx, `SELECT e.state,e.attempts FROM operator_events e
					JOIN operator_payments p USING(payment_id) WHERE p.shop_ref=$1`, next.ShopRef).Scan(&state, &attempts); err != nil {
					t.Fatal(err)
				}
				time.Sleep(10 * time.Millisecond)
			}
			if state != test.state || attempts != test.attempts || int(calls.Load()) != test.attempts {
				t.Fatalf("state=%s attempts=%d requests=%d, want %s after %d", state, attempts, calls.Load(), test.state, test.attempts)
			}
		})
	}
}
