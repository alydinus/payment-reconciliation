package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed schema.sql
var schema string

//go:embed web
var web embed.FS

var uuidPattern = regexp.MustCompile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

type shop struct {
	db, registrationDB, coordinatorDB *pgxpool.Pool
	operatorURL, token                string
	secret                            []byte
	passwords                         map[string]string
	client                            *http.Client
	root                              context.Context
	runGate                           chan struct{}
}

func required(name string) string {
	value := os.Getenv(name)
	if value == "" {
		log.Fatal("missing configuration ", name)
	}
	return value
}

func openPool(ctx context.Context, connection string, max int32) *pgxpool.Pool {
	config, err := pgxpool.ParseConfig(connection)
	if err != nil {
		log.Fatal("invalid database configuration")
	}
	config.MaxConns = max
	config.ConnConfig.ConnectTimeout = 3 * time.Second
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		log.Fatal("unable to initialize database pool")
	}
	return pool
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	databaseURL := required("DATABASE_URL")
	s := &shop{
		db: openPool(ctx, databaseURL, 20), registrationDB: openPool(ctx, databaseURL, 2),
		coordinatorDB: openPool(ctx, databaseURL, 1),
		operatorURL:   strings.TrimRight(required("OPERATOR_URL"), "/"),
		token:         required("SERVICE_TOKEN"), secret: []byte(required("WEBHOOK_SECRET")),
		passwords: map[string]string{"shopper": required("SHOPPER_PASSWORD"), "other": required("OTHER_PASSWORD"), "admin": required("ADMIN_PASSWORD")},
		client:    &http.Client{Timeout: 2 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
		root:      ctx,
		runGate:   make(chan struct{}, 1),
	}
	defer s.db.Close()
	defer s.registrationDB.Close()
	defer s.coordinatorDB.Close()
	initCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	_, err := s.db.Exec(initCtx, schema)
	cancel()
	if err != nil {
		log.Fatal("unable to apply shop schema")
	}
	go s.registrationWorker(ctx)
	go s.registrationWorker(ctx)
	if os.Getenv("SCHEDULER_DISABLED") != "true" {
		go s.schedule(ctx)
	}
	address := os.Getenv("LISTEN_ADDR")
	if address == "" {
		address = ":8080"
	}
	server := &http.Server{
		Addr: address, Handler: s.routes(),
		ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second,
		WriteTimeout: 8 * time.Second, IdleTimeout: 30 * time.Second,
		BaseContext: func(_ net.Listener) context.Context { return ctx },
	}
	go func() {
		<-ctx.Done()
		shutdownCtx, finish := context.WithTimeout(context.Background(), 5*time.Second)
		defer finish()
		server.Shutdown(shutdownCtx)
	}()
	if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		log.Fatal("shop HTTP listener failed")
	}
}

func (s *shop) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, web, "web/index.html")
	})
	mux.Handle("GET /web/", http.FileServerFS(web))
	mux.HandleFunc("POST /login", s.login)
	mux.HandleFunc("POST /logout", logout)
	mux.HandleFunc("GET /api/account", s.shopper(s.account))
	mux.HandleFunc("POST /api/top-ups", s.shopper(s.startTopUp))
	mux.HandleFunc("POST /api/orders/{id}/pay", s.shopper(s.payOrder))
	mux.HandleFunc("POST /webhooks/operator", s.webhook)
	mux.HandleFunc("POST /api/reconciliations", s.admin(s.startReconciliation))
	mux.HandleFunc("GET /api/reconciliations", s.admin(s.listRuns))
	mux.HandleFunc("GET /api/reconciliations/{id}", s.admin(s.runDetails))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method == http.MethodPost && r.URL.Path != "/webhooks/operator" {
			origin := r.Header.Get("Origin")
			scheme := "http"
			if r.TLS != nil {
				scheme = "https"
			}
			if origin != "" {
				u, err := url.Parse(origin)
				if err != nil || origin != scheme+"://"+r.Host || u.Host != r.Host {
					writeError(w, http.StatusForbidden, "invalid_origin")
					return
				}
			}
		}
		mux.ServeHTTP(w, r)
	})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"error": message})
}

func storageError(w http.ResponseWriter) {
	writeError(w, http.StatusServiceUnavailable, "storage_unavailable")
}

func decodeJSON(r io.Reader, data any) error {
	decoder := json.NewDecoder(r)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(data); err != nil {
		return err
	}
	if err := decoder.Decode(new(any)); !errors.Is(err, io.EOF) {
		return errors.New("expected one JSON document")
	}
	return nil
}

func (s *shop) digest(value string) []byte {
	mac := hmac.New(sha256.New, s.secret)
	mac.Write([]byte(value))
	return mac.Sum(nil)
}

func (s *shop) login(w http.ResponseWriter, r *http.Request) {
	var input struct{ Username, Password string }
	if err := decodeJSON(http.MaxBytesReader(w, r.Body, 4096), &input); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_input")
		return
	}
	password, exists := s.passwords[input.Username]
	if !exists || subtle.ConstantTimeCompare([]byte(password), []byte(input.Password)) != 1 {
		writeError(w, http.StatusUnauthorized, "invalid_credentials")
		return
	}
	expiry := time.Now().Add(12 * time.Hour)
	value := input.Username + "." + strconv.FormatInt(expiry.Unix(), 10)
	http.SetCookie(w, &http.Cookie{
		Name: "shop_session", Value: value + "." + hex.EncodeToString(s.digest("shop-session:"+value)),
		Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: r.TLS != nil, Expires: expiry,
	})
	writeJSON(w, http.StatusOK, map[string]string{"username": input.Username})
}

func logout(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name: "shop_session", Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: r.TLS != nil, MaxAge: -1,
	})
	w.WriteHeader(http.StatusNoContent)
}

func (s *shop) session(r *http.Request) string {
	cookie, err := r.Cookie("shop_session")
	if err != nil {
		return ""
	}
	parts := strings.Split(cookie.Value, ".")
	if len(parts) != 3 {
		return ""
	}
	expiry, err := strconv.ParseInt(parts[1], 10, 64)
	if err != nil || expiry <= time.Now().Unix() {
		return ""
	}
	signature, err := hex.DecodeString(parts[2])
	if err != nil || !hmac.Equal(signature, s.digest("shop-session:"+parts[0]+"."+parts[1])) {
		return ""
	}
	if _, ok := s.passwords[parts[0]]; !ok {
		return ""
	}
	return parts[0]
}

func (s *shop) authorize(r *http.Request, w http.ResponseWriter, operator bool) string {
	username := s.session(r)
	if username == "" {
		writeError(w, http.StatusUnauthorized, "unauthenticated")
		return ""
	}
	for _, requested := range r.Header.Values("X-Shop-User") {
		if requested != username {
			writeError(w, http.StatusForbidden, "identity_mismatch")
			return ""
		}
	}
	if (username == "admin") != operator {
		writeError(w, http.StatusForbidden, "forbidden")
		return ""
	}
	return username
}

func (s *shop) shopper(handler func(http.ResponseWriter, *http.Request, string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if username := s.authorize(r, w, false); username != "" {
			handler(w, r, username)
		}
	}
}

func (s *shop) admin(handler http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.authorize(r, w, true) != "" {
			handler(w, r)
		}
	}
}
