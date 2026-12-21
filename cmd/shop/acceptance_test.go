package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	testPassword = "local-fixture-password"
	testToken    = "local-fixture-service"
	testSecret   = "local-fixture-signing-key"
	firstOrder   = "00000000-0000-4000-8000-000000000001"
	secondOrder  = "00000000-0000-4000-8000-000000000002"
	otherOrder   = "00000000-0000-4000-8000-000000000003"
)

func TestShopChildProcess(t *testing.T) {
	if os.Getenv("RECON_TEST_CHILD") == "shop" {
		main()
		os.Exit(0)
	}
}

func testUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = (b[6] & 15) | 64
	b[8] = (b[8] & 63) | 128
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[:4], b[4:6], b[6:8], b[8:10], b[10:])
}

func testDSN(t *testing.T, base string) (string, *pgxpool.Pool) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	root, err := pgxpool.New(ctx, base)
	if err != nil {
		t.Fatal("invalid test database configuration")
	}
	t.Cleanup(root.Close)
	name := "recon_test_" + strings.ReplaceAll(testUUID(), "-", "")
	if _, err := root.Exec(ctx, "CREATE SCHEMA "+name); err != nil {
		t.Fatal("cannot create isolated schema", err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		if _, err := root.Exec(ctx, "DROP SCHEMA "+name+" CASCADE"); err != nil {
			t.Error("could not remove isolated schema", err)
		}
	})
	dsn := base + " search_path=" + name
	if strings.Contains(base, "://") {
		u, err := url.Parse(base)
		if err != nil {
			t.Fatal("invalid connection URL")
		}
		q := u.Query()
		q.Set("search_path", name)
		u.RawQuery = q.Encode()
		dsn = u.String()
	}
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal("cannot open isolated database pool")
	}
	t.Cleanup(pool.Close)
	return dsn, pool
}

func localhost(t *testing.T) string {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	return listener.Addr().String()
}

type process struct {
	cmd     *exec.Cmd
	logPath string
}

func launch(t *testing.T, bin string, args []string, env ...string) *process {
	t.Helper()
	logFile, err := os.CreateTemp(t.TempDir(), "service.log")
	if err != nil {
		t.Fatal(err)
	}
	defer logFile.Close()
	cmd := exec.Command(bin, args...)
	cmd.Env = append(os.Environ(), "SERVICE_TOKEN="+testToken, "WEBHOOK_SECRET="+testSecret,
		"ADMIN_PASSWORD="+testPassword, "SHOPPER_PASSWORD="+testPassword, "OTHER_PASSWORD="+testPassword)
	cmd.Env = append(cmd.Env, env...)
	cmd.Stdout, cmd.Stderr = logFile, logFile
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	p := &process{cmd: cmd, logPath: logFile.Name()}
	t.Cleanup(func() {
		p.stop()
		// The race detector reports to the service log, which nothing else reads.
		if data, _ := os.ReadFile(p.logPath); bytes.Contains(data, []byte("DATA RACE")) {
			t.Errorf("race detected in service: %s", data)
		}
	})
	return p
}

func (p *process) stop() {
	if p.cmd.ProcessState == nil {
		_ = p.cmd.Process.Kill()
		_ = p.cmd.Wait()
	}
}

func await(t *testing.T, max time.Duration, what string, ready func() bool) {
	t.Helper()
	deadline := time.Now().Add(max)
	for {
		if ready() {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting for " + what)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func (p *process) ready(t *testing.T, address, path string) {
	t.Helper()
	client := &http.Client{Timeout: 300 * time.Millisecond}
	await(t, 8*time.Second, address+path, func() bool {
		response, err := client.Get(address + path)
		if err == nil {
			response.Body.Close()
			return response.StatusCode == 200
		}
		data, _ := os.ReadFile(p.logPath)
		if bytes.Contains(data, []byte("failed")) {
			t.Fatalf("startup failed: %s", data)
		}
		return false
	})
}

type interceptor func(http.ResponseWriter, *http.Request, http.Handler)
type fixture struct {
	t                                    *testing.T
	db, operatorDB                       *pgxpool.Pool
	shopDSN, shopAddress, operatorURL    string
	proxy                                *httptest.Server
	fault                                atomic.Pointer[interceptor]
	shopProc                             *process
	shopper, other, admin, operatorAdmin *http.Client
}

func makeFixture(t *testing.T, base, operatorBinary string) *fixture {
	t.Helper()
	f := &fixture{t: t}
	f.shopDSN, f.db = testDSN(t, base)
	operatorDSN, operatorDB := testDSN(t, base)
	f.operatorDB = operatorDB
	f.shopAddress = localhost(t)
	operatorAddress := localhost(t)
	f.operatorURL = "http://" + operatorAddress
	target, _ := url.Parse(f.operatorURL)
	proxy := httputil.NewSingleHostReverseProxy(target)
	f.proxy = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if hook := f.fault.Load(); hook != nil {
			(*hook)(w, r, proxy)
			return
		}
		proxy.ServeHTTP(w, r)
	}))
	t.Cleanup(f.proxy.Close)
	op := launch(t, operatorBinary, nil, "LISTEN_ADDR="+operatorAddress,
		"DATABASE_URL="+operatorDSN, "SHOP_URL="+f.shopURL())
	op.ready(t, f.operatorURL, "/healthz")
	f.startShop(false)
	f.shopper = f.login(f.shopURL(), "shopper", 200)
	f.other = f.login(f.shopURL(), "other", 200)
	f.admin = f.login(f.shopURL(), "admin", 200)
	f.operatorAdmin = f.login(f.operatorURL, "admin", 204)
	return f
}

func (f *fixture) shopURL() string { return "http://" + f.shopAddress }

func (f *fixture) startShop(scheduled bool) {
	f.t.Helper()
	bin, err := os.Executable()
	if err != nil {
		f.t.Fatal(err)
	}
	f.shopProc = launch(f.t, bin, []string{"-test.run=^TestShopChildProcess$"},
		"RECON_TEST_CHILD=shop", "LISTEN_ADDR="+f.shopAddress, "DATABASE_URL="+f.shopDSN,
		"OPERATOR_URL="+f.proxy.URL, fmt.Sprintf("SCHEDULER_DISABLED=%t", !scheduled))
	f.shopProc.ready(f.t, f.shopURL(), "/")
}

func (f *fixture) intercept(hook interceptor) func() {
	f.fault.Store(&hook)
	return func() { f.fault.Store(nil) }
}

type httpResult struct {
	code int
	body []byte
	err  error
}

func send(client *http.Client, method, address string, body []byte, headers map[string]string) httpResult {
	request, err := http.NewRequest(method, address, bytes.NewReader(body))
	if err != nil {
		return httpResult{err: err}
	}
	request.Header.Set("Content-Type", "application/json")
	for key, val := range headers {
		request.Header.Set(key, val)
	}
	response, err := client.Do(request)
	if err != nil {
		return httpResult{err: err}
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(response.Body)
	return httpResult{response.StatusCode, raw, err}
}

func expect(t *testing.T, result httpResult, status int, into any) {
	t.Helper()
	if result.err != nil || result.code != status {
		t.Fatalf("expected HTTP %d, got %d %s (%v)", status, result.code, result.body, result.err)
	}
	if into != nil {
		if err := json.Unmarshal(result.body, into); err != nil {
			t.Fatalf("invalid response JSON: %v", err)
		}
	}
}

func payload(v any) []byte {
	raw, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return raw
}

func (f *fixture) login(base, user string, status int) *http.Client {
	f.t.Helper()
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Timeout: 10 * time.Second, Jar: jar}
	expect(f.t, send(client, "POST", base+"/login", payload(map[string]string{"username": user, "password": testPassword}), nil), status, nil)
	return client
}

func (f *fixture) modeManual() {
	f.t.Helper()
	expect(f.t, send(f.operatorAdmin, "POST", f.operatorURL+"/demo/mode", []byte(`{"mode":"manual"}`), nil), 200, nil)
}

func (f *fixture) topUp(amount int64, key string, status int) topUp {
	f.t.Helper()
	var row topUp
	expect(f.t, send(f.shopper, "POST", f.shopURL()+"/api/top-ups",
		payload(map[string]int64{"amountCents": amount}), map[string]string{"Idempotency-Key": key}), status, &row)
	return row
}

func (f *fixture) finalize(ref, status, delivery string) {
	f.t.Helper()
	expect(f.t, send(f.operatorAdmin, "POST", f.operatorURL+"/demo/payments/"+ref,
		payload(map[string]string{"status": status, "delivery": delivery}), nil), 200, nil)
}

func (f *fixture) queryPayment(ref string) payment {
	f.t.Helper()
	p := payment{ShopRef: ref}
	err := f.operatorDB.QueryRow(context.Background(), `SELECT payment_id, shopper_ref, amount_cents,
  currency,status,updated_at FROM operator_payments WHERE shop_ref=$1`, ref).
		Scan(&p.PaymentID, &p.ShopperRef, &p.AmountCents, &p.Currency, &p.Status, &p.UpdatedAt)
	if err != nil {
		f.t.Fatal(err)
	}
	return p
}

type signedEvent struct {
	payment
	EventID string `json:"eventId"`
}

func (f *fixture) deliver(client *http.Client, event signedEvent, at time.Time, valid bool) httpResult {
	raw := payload(event)
	timestamp := fmt.Sprint(at.Unix())
	secret := testSecret
	if !valid {
		secret = "untrusted-test-key"
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(timestamp + "."))
	mac.Write(raw)
	return send(client, "POST", f.shopURL()+"/webhooks/operator", raw, map[string]string{
		"X-Timestamp": timestamp, "X-Signature": hex.EncodeToString(mac.Sum(nil)),
	})
}

func (f *fixture) account(client *http.Client) accountView {
	f.t.Helper()
	var view accountView
	expect(f.t, send(client, "GET", f.shopURL()+"/api/account", nil, nil), 200, &view)
	var sum int64
	for _, entry := range view.Entries {
		sum += entry.DeltaCents
	}
	if sum != view.BalanceCents || sum < 0 {
		f.t.Fatalf("wallet=%d signed ledger sum=%d", view.BalanceCents, sum)
	}
	return view
}

type ledgerView struct {
	TopUpID, OrderID, Source, RunID string
	DeltaCents                      int64
	CreatedAt                       time.Time
}
type accountView struct {
	BalanceCents int64
	TopUps       []topUp
	Orders       []struct{ ID, Status string }
	Attempts     []attempt
	Entries      []ledgerView
}
type runView struct {
	ID, Status, Error string
	Scanned           int
	Duplicates        int
	Recovered         []ledgerView
	Discrepancies     []struct{ Reason string }
}

func (f *fixture) startRun() httpResult {
	return send(f.admin, "POST", f.shopURL()+"/api/reconciliations", nil, nil)
}

func (f *fixture) waitRun(id string) runView {
	f.t.Helper()
	var run runView
	await(f.t, 30*time.Second, "run "+id, func() bool {
		expect(f.t, send(f.admin, "GET", f.shopURL()+"/api/reconciliations/"+id, nil, nil), 200, &run)
		return run.Status != "running"
	})
	return run
}

func (f *fixture) run() runView {
	f.t.Helper()
	var started runView
	await(f.t, 3*time.Second, "reconciliation lock release", func() bool {
		reply := f.startRun()
		if reply.code == 409 {
			return false
		}
		expect(f.t, reply, 202, &started)
		return true
	})
	return f.waitRun(started.ID)
}

func (f *fixture) sql(statement string, args ...any) {
	f.t.Helper()
	if _, err := f.db.Exec(context.Background(), statement, args...); err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) pay(client *http.Client, order, key string) httpResult {
	return send(client, "POST", f.shopURL()+"/api/orders/"+order+"/pay", nil, map[string]string{"Idempotency-Key": key})
}

func concurrently(n int, work func(int)) {
	var ready, finished sync.WaitGroup
	start := make(chan struct{})
	ready.Add(n)
	finished.Add(n)
	for index := range n {
		go func() {
			defer finished.Done()
			ready.Done()
			<-start
			work(index)
		}()
	}
	ready.Wait()
	close(start)
	finished.Wait()
}

func buildOperator(t *testing.T) string {
	t.Helper()
	bin := filepath.Join(t.TempDir(), "operator.exe")
	build := exec.Command(filepath.Join(runtime.GOROOT(), "bin", "go"), "build", "-o", bin, "../operator")
	if output, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build operator: %v\n%s", err, output)
	}
	return bin
}

func TestPostgreSQLAcceptance(t *testing.T) {
	base := os.Getenv("RECON_TEST_DATABASE_URL")
	if base == "" {
		t.Skip("set RECON_TEST_DATABASE_URL for real PostgreSQL acceptance tests")
	}
	t.Parallel()
	bin := buildOperator(t)
	for _, scenario := range []struct {
		name string
		run  func(*fixture)
	}{
		{"AC-1_AC-2_top_up_lifecycle", testTopUpLifecycle},
		{"AC-3_restart_recovery", testRestartRecovery},
		{"AC-4_AC-5_deduplication", testDeduplication},
		{"AC-6_AC-7_AC-8_order_races", testOrderRaces},
		{"AC-9_AC-14_untrusted_and_stale_evidence", testUntrustedEvidence},
		{"AC-10_failed_page", testFailedPage},
		{"AC-11_burst_and_replay", testBurst},
		{"AC-12_commit_boundaries", testCommitBoundaries},
		{"AC-15_registration_isolation", testRegistrationIsolation},
	} {
		t.Run(scenario.name, func(t *testing.T) { scenario.run(makeFixture(t, base, bin)) })
	}
}
