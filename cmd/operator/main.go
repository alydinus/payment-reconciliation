package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schema string

//go:embed demo.html
var demo []byte

type operator struct {
	db                                        *pgxpool.Pool
	client                                    *http.Client
	shopURL, token, secret, password, session string
	autoDelay                                 time.Duration
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	cfg, err := pgxpool.ParseConfig(required("DATABASE_URL"))
	if err != nil {
		log.Fatal("invalid operator database configuration")
	}
	cfg.MaxConns = 24
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		log.Fatal("operator database unavailable")
	}
	defer db.Close()
	setup, cancel := context.WithTimeout(ctx, 10*time.Second)
	_, err = db.Exec(setup, schema)
	cancel()
	if err != nil {
		log.Fatal("operator schema initialization failed")
	}

	op := &operator{
		db: db, shopURL: strings.TrimRight(required("SHOP_URL"), "/"),
		token: required("SERVICE_TOKEN"), secret: required("WEBHOOK_SECRET"),
		password: required("ADMIN_PASSWORD"), session: hex.EncodeToString(randBytes(32)),
		autoDelay: 2 * time.Second,
		client:    &http.Client{Timeout: 2 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}
	if value := os.Getenv("OPERATOR_AUTO_DELAY"); value != "" {
		op.autoDelay, err = time.ParseDuration(value)
		if err != nil || op.autoDelay <= 0 {
			log.Fatal("invalid operator auto delay")
		}
	}
	addr := os.Getenv("LISTEN_ADDR")
	if addr == "" {
		addr = ":8081"
	}
	server := &http.Server{Addr: addr, Handler: op.routes(), ReadHeaderTimeout: 2 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second, BaseContext: func(net.Listener) context.Context { return ctx }}
	go op.autoWorker(ctx)
	for range 8 {
		go op.deliveryWorker(ctx)
	}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("operator HTTP listener failed")
	}
}

func required(name string) string {
	value := os.Getenv(name)
	if value == "" {
		log.Fatalf("missing %s", name)
	}
	return value
}

func randBytes(n int) []byte {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return b
}

func uuid() string {
	b := randBytes(16)
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	s := hex.EncodeToString(b)
	return s[:8] + "-" + s[8:12] + "-" + s[12:16] + "-" + s[16:20] + "-" + s[20:]
}

func validUUID(id string) bool {
	if len(id) != 36 || id[8] != '-' || id[13] != '-' || id[18] != '-' || id[23] != '-' || strings.ToLower(id) != id {
		return false
	}
	b, err := hex.DecodeString(strings.ReplaceAll(id, "-", ""))
	return err == nil && len(b) == 16
}

func respond(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func problem(w http.ResponseWriter, status int, code string) {
	respond(w, status, map[string]string{"error": code})
}

func unavailable(w http.ResponseWriter) { problem(w, 503, "storage_unavailable") }

func decode(w http.ResponseWriter, r *http.Request, target any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	d.DisallowUnknownFields()
	if d.Decode(target) != nil || d.Decode(new(any)) != io.EOF {
		problem(w, 400, "invalid_input")
		return false
	}
	return true
}

func matches(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

func service(token string, handler http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !matches(r.Header.Get("Authorization"), "Bearer "+token) {
			problem(w, 401, "unauthorized")
			return
		}
		handler(w, r)
	}
}

func sameOrigin(r *http.Request) bool {
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	origin := r.Header.Get("Origin")
	return r.Header.Get("Sec-Fetch-Site") != "cross-site" && (origin == "" || origin == scheme+"://"+r.Host)
}

func (op *operator) admin(handler http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie("operator_session")
		if err != nil || !matches(c.Value, op.session) {
			problem(w, 401, "unauthorized")
			return
		}
		if r.Method != "GET" && !sameOrigin(r) {
			problem(w, 403, "forbidden")
			return
		}
		handler(w, r)
	}
}

func (op *operator) login(w http.ResponseWriter, r *http.Request) {
	if !sameOrigin(r) {
		problem(w, 403, "forbidden")
		return
	}
	var credentials struct {
		Username string
		Password string
	}
	if !decode(w, r, &credentials) {
		return
	}
	if credentials.Username != "admin" || !matches(credentials.Password, op.password) {
		problem(w, 401, "unauthorized")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: "operator_session", Value: op.session, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: r.TLS != nil})
	w.WriteHeader(204)
}

func (op *operator) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("PUT /payments/{shopRef}", service(op.token, op.register))
	mux.HandleFunc("GET /payments", service(op.token, op.list))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if op.db.Ping(r.Context()) != nil {
			unavailable(w)
			return
		}
		w.WriteHeader(200)
	})
	mux.HandleFunc("POST /login", op.login)
	mux.HandleFunc("GET /demo", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(demo)
	})
	mux.HandleFunc("GET /demo/payments", op.admin(op.demoList))
	mux.HandleFunc("POST /demo/mode", op.admin(op.mode))
	mux.HandleFunc("POST /demo/payments/{shopRef}", op.admin(op.finalize))
	return mux
}
