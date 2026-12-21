package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type payment struct {
	ShopRef     string    `json:"shopRef"`
	ShopperRef  string    `json:"shopperRef"`
	PaymentID   string    `json:"paymentId"`
	AmountCents int64     `json:"amountCents"`
	Currency    string    `json:"currency"`
	Status      string    `json:"status"`
	UpdatedAt   time.Time `json:"updatedAt"`
	Sequence    int64     `json:"sequence"`
	CreatedAt   time.Time `json:"createdAt"`
	Delivery    string    `json:"delivery"`
}

func shopperRef(username string) string {
	if username == "shopper" {
		return "00000000-0000-4000-8000-000000000101"
	}
	return "00000000-0000-4000-8000-000000000102"
}

type operatorStatus int

func (operatorStatus) Error() string { return "operator request rejected" }

func (s *shop) operatorRequest(ctx context.Context, method, path string, body []byte, target any) error {
	req, err := http.NewRequestWithContext(ctx, method, s.operatorURL+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+s.token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	response, err := s.client.Do(req)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return operatorStatus(response.StatusCode)
	}
	const limit = 128 << 10
	raw, err := io.ReadAll(io.LimitReader(response.Body, limit+1))
	if err != nil || len(raw) > limit {
		return errors.New("invalid operator response body")
	}
	return decodeJSON(bytes.NewReader(raw), target)
}

func (s *shop) register(ctx context.Context, pool *pgxpool.Pool, ref, username string, amount int64) error {
	owner := shopperRef(username)
	body, err := json.Marshal(map[string]any{
		"shopRef": ref, "shopperRef": owner, "amountCents": amount, "currency": "USD",
	})
	if err != nil {
		return err
	}
	var p payment
	if err := s.operatorRequest(ctx, http.MethodPut, "/payments/"+ref, body, &p); err != nil {
		return err
	}
	if p.ShopRef != ref || p.ShopperRef != owner || p.AmountCents != amount ||
		p.Currency != "USD" || !uuidPattern.MatchString(p.PaymentID) {
		return errors.New("invalid payment registration")
	}
	result, err := pool.Exec(ctx, `
		UPDATE top_ups SET operator_id=$2
		WHERE id=$1 AND (operator_id IS NULL OR operator_id=$2)`, ref, p.PaymentID)
	if err == nil && result.RowsAffected() != 1 {
		return errors.New("operator binding mismatch")
	}
	return err
}

func (s *shop) registrationWorker(ctx context.Context) {
	for ctx.Err() == nil {
		if s.retryRegistration(ctx) {
			continue
		}
		timer := time.NewTimer(250 * time.Millisecond)
		select {
		case <-ctx.Done():
			timer.Stop()
		case <-timer.C:
		}
	}
}

func (s *shop) retryRegistration(ctx context.Context) bool {
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	var ref, username string
	var amount int64
	err := s.registrationDB.QueryRow(ctx, `
		WITH due AS (
			SELECT id FROM top_ups WHERE operator_id IS NULL AND next_attempt_at <= clock_timestamp()
			ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
		)
		UPDATE top_ups SET next_attempt_at=clock_timestamp() +
			make_interval(secs => 4 + (1 << LEAST(registration_attempts,5))),
			registration_attempts=registration_attempts+1
		FROM due WHERE top_ups.id=due.id
		RETURNING top_ups.id,shopper_id,amount_cents`).Scan(&ref, &username, &amount)
	if err != nil {
		return false
	}
	_ = s.register(ctx, s.registrationDB, ref, username, amount)
	return true
}

func (s *shop) webhook(w http.ResponseWriter, r *http.Request) {
	const maxBytes = 16 << 10
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBytes))
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	timestamp := r.Header.Get("X-Timestamp")
	signature := r.Header.Get("X-Signature")
	if !s.verifySignature(timestamp, signature, raw, time.Now()) {
		writeError(w, http.StatusUnauthorized, "invalid_signature")
		return
	}
	var event struct {
		payment
		EventID string `json:"eventId"`
	}
	if err := decodeJSON(bytes.NewReader(raw), &event); err != nil || !uuidPattern.MatchString(event.EventID) {
		writeError(w, http.StatusBadRequest, "invalid_event")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	outcome, err := s.observe(ctx, s.db, event.payment, "")
	switch {
	case err != nil || outcome == "registration_pending":
		storageError(w)
	case outcome != "" && outcome != "duplicate":
		writeError(w, http.StatusConflict, outcome)
	default:
		w.WriteHeader(http.StatusNoContent)
	}
}

func (s *shop) verifySignature(timestamp, signature string, raw []byte, now time.Time) bool {
	seconds, err := strconv.ParseInt(timestamp, 10, 64)
	if err != nil || seconds < now.Unix()-300 || seconds > now.Unix()+300 {
		return false
	}
	provided, err := hex.DecodeString(signature)
	return err == nil && hmac.Equal(provided, s.digest(timestamp+"."+string(raw)))
}

func (s *shop) observe(ctx context.Context, db interface {
	Begin(context.Context) (pgx.Tx, error)
}, p payment, runID string) (string, error) {
	var outcome string
	err := transact(ctx, db, func(tx pgx.Tx) error {
		var err error
		outcome, err = applyPayment(ctx, tx, p, runID)
		if err != nil {
			return err
		}
		if outcome == "" || outcome == "duplicate" || (outcome == "registration_pending" && runID == "") {
			return nil
		}
		_, err = tx.Exec(ctx, `INSERT INTO discrepancies (run_id,shop_ref,payment_id,reason)
			VALUES (NULLIF($1,'')::uuid,$2,$3,$4)`, runID, validReference(p.ShopRef), validReference(p.PaymentID), outcome)
		return err
	})
	return outcome, err
}

func validReference(ref string) string {
	if !uuidPattern.MatchString(ref) {
		return ""
	}
	return ref
}

func applyPayment(ctx context.Context, tx pgx.Tx, p payment, runID string) (string, error) {
	if !uuidPattern.MatchString(p.ShopRef) || !uuidPattern.MatchString(p.PaymentID) {
		return "invalid_reference", nil
	}
	var username, currency, state string
	var amount int64
	var boundID *string
	err := tx.QueryRow(ctx, `
		SELECT shopper_id,currency,status,amount_cents,operator_id::text
		FROM top_ups WHERE id=$1 FOR UPDATE`, p.ShopRef).
		Scan(&username, &currency, &state, &amount, &boundID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "unknown_reference", nil
	}
	if err != nil {
		return "", err
	}
	switch {
	case p.ShopperRef != shopperRef(username):
		return "owner_mismatch", nil
	case p.Currency != currency:
		return "currency_mismatch", nil
	case p.AmountCents != amount:
		return "amount_mismatch", nil
	case p.Status != "pending" && p.Status != "confirmed" && p.Status != "failed":
		return "invalid_status", nil
	case boundID == nil:
		return "registration_pending", nil
	case !strings.EqualFold(p.PaymentID, *boundID):
		return "payment_mismatch", nil
	case p.Status == "pending" || p.Status == state:
		return "duplicate", nil
	case state != "pending":
		return "terminal_conflict", nil
	}
	if p.Status == "confirmed" {
		if _, err := tx.Exec(ctx, "UPDATE wallets SET balance_cents=balance_cents+$2 WHERE shopper_id=$1", username, amount); err != nil {
			return "", err
		}
		source := "notification"
		if runID != "" {
			source = "reconciliation"
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO entries (shopper_id,delta_cents,top_up_id,source,run_id,created_at)
			VALUES ($1,$2,$3,$4,NULLIF($5,'')::uuid,clock_timestamp())`, username, amount, p.ShopRef, source, runID); err != nil {
			return "", err
		}
	}
	_, err = tx.Exec(ctx, "UPDATE top_ups SET status=$2,finalized_at=clock_timestamp() WHERE id=$1", p.ShopRef, p.Status)
	return "", err
}
