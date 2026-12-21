package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"math/rand/v2"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type topUp struct {
	ID          string    `json:"id"`
	ShopRef     string    `json:"shopRef"`
	AmountCents int64     `json:"amountCents"`
	Status      string    `json:"status"`
	CreatedAt   time.Time `json:"createdAt"`
}

type attempt struct {
	ID        string    `json:"id"`
	OrderID   string    `json:"orderId"`
	Status    string    `json:"status"`
	Error     string    `json:"error,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
}

func transact(ctx context.Context, pool interface {
	Begin(context.Context) (pgx.Tx, error)
}, fn func(pgx.Tx) error) error {
	for tries := 0; ; tries++ {
		err := pgx.BeginFunc(ctx, pool, fn)
		var pgErr *pgconn.PgError
		if tries == 3 || !errors.As(err, &pgErr) || (pgErr.Code != "40P01" && pgErr.Code != "40001") {
			return err
		}
		timer := time.NewTimer(time.Duration(rand.IntN(20)+5) * time.Millisecond)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
}

func validateEmptyObject(w http.ResponseWriter, r *http.Request) error {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	decoder.DisallowUnknownFields()
	var body *struct{}
	err := decoder.Decode(&body)
	if errors.Is(err, io.EOF) {
		return nil
	}
	if err != nil || body == nil {
		return errors.New("expected empty JSON object")
	}
	if err := decoder.Decode(new(any)); !errors.Is(err, io.EOF) {
		return errors.New("expected one JSON document")
	}
	return nil
}

func (s *shop) startTopUp(w http.ResponseWriter, r *http.Request, username string) {
	key := r.Header.Get("Idempotency-Key")
	var input struct{ AmountCents int64 }
	if !uuidPattern.MatchString(key) ||
		decodeJSON(http.MaxBytesReader(w, r.Body, 4096), &input) != nil ||
		input.AmountCents < 1 || input.AmountCents > 1_000_000 {
		writeError(w, http.StatusBadRequest, "invalid_input")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 6*time.Second)
	defer cancel()
	var row topUp
	var bound, created bool
	err := transact(ctx, s.db, func(tx pgx.Tx) error {
		result, err := tx.Exec(ctx, `
			INSERT INTO top_ups (shopper_id, intent_key, amount_cents, next_attempt_at)
			VALUES ($1,$2,$3,clock_timestamp() + interval '3 seconds')
			ON CONFLICT (shopper_id,intent_key) DO NOTHING`, username, key, input.AmountCents)
		if err != nil {
			return err
		}
		created = result.RowsAffected() == 1
		return tx.QueryRow(ctx, `
			SELECT id,amount_cents,status,created_at,operator_id IS NOT NULL
			FROM top_ups WHERE shopper_id=$1 AND intent_key=$2`, username, key).
			Scan(&row.ID, &row.AmountCents, &row.Status, &row.CreatedAt, &bound)
	})
	if err != nil {
		storageError(w)
		return
	}
	if row.AmountCents != input.AmountCents {
		writeError(w, http.StatusConflict, "key_conflict")
		return
	}
	row.ShopRef = row.ID
	row.CreatedAt = row.CreatedAt.UTC()
	code := http.StatusOK
	if created {
		code = http.StatusCreated
	}
	if !bound && s.register(ctx, s.db, row.ID, username, row.AmountCents) != nil {
		code = http.StatusAccepted
	}
	writeJSON(w, code, row)
}

func (s *shop) payOrder(w http.ResponseWriter, r *http.Request, username string) {
	key, orderID := r.Header.Get("Idempotency-Key"), strings.ToLower(r.PathValue("id"))
	if !uuidPattern.MatchString(key) || !uuidPattern.MatchString(orderID) {
		writeError(w, http.StatusBadRequest, "invalid_input")
		return
	}
	if err := validateEmptyObject(w, r); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_input")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	var result attempt
	var failure string
	err := transact(ctx, s.db, func(tx pgx.Tx) error {
		failure = ""
		var balance int64
		if err := tx.QueryRow(ctx, "SELECT balance_cents FROM wallets WHERE shopper_id=$1 FOR UPDATE", username).Scan(&balance); err != nil {
			return err
		}
		err := tx.QueryRow(ctx, `
			SELECT id,order_id,outcome,created_at FROM attempts WHERE shopper_id=$1 AND intent_key=$2`, username, key).
			Scan(&result.ID, &result.OrderID, &result.Status, &result.CreatedAt)
		if err == nil {
			if result.OrderID != orderID {
				failure = "key_conflict"
			}
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		var price int64
		var state string
		err = tx.QueryRow(ctx, "SELECT price_cents,status FROM orders WHERE shopper_id=$1 AND id=$2 FOR UPDATE", username, orderID).
			Scan(&price, &state)
		if errors.Is(err, pgx.ErrNoRows) {
			failure = "order_not_found"
			return nil
		}
		if err != nil {
			return err
		}
		result.OrderID = orderID
		switch {
		case state == "paid":
			result.Status = "already_paid"
		case balance < price:
			result.Status = "insufficient_funds"
		default:
			result.Status = "paid"
			tag, err := tx.Exec(ctx, "UPDATE wallets SET balance_cents=balance_cents-$2 WHERE shopper_id=$1 AND balance_cents >= $2", username, price)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return errors.New("wallet debit invariant")
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO entries (shopper_id,delta_cents,order_id,source,created_at)
				VALUES ($1,$2,$3,'order',clock_timestamp())`, username, -price, orderID); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, "UPDATE orders SET status='paid',paid_at=clock_timestamp() WHERE id=$1", orderID); err != nil {
				return err
			}
		}
		return tx.QueryRow(ctx, `
			INSERT INTO attempts (shopper_id,intent_key,order_id,outcome,created_at)
			VALUES ($1,$2,$3,$4,clock_timestamp()) RETURNING id,created_at`, username, key, orderID, result.Status).
			Scan(&result.ID, &result.CreatedAt)
	})
	switch {
	case err != nil:
		storageError(w)
	case failure == "order_not_found":
		writeError(w, http.StatusNotFound, failure)
	case failure != "":
		writeError(w, http.StatusConflict, failure)
	case result.Status != "paid":
		result.Error = result.Status
		result.CreatedAt = result.CreatedAt.UTC()
		writeJSON(w, http.StatusConflict, result)
	default:
		result.CreatedAt = result.CreatedAt.UTC()
		writeJSON(w, http.StatusOK, result)
	}
}

func (s *shop) account(w http.ResponseWriter, r *http.Request, username string) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	var body json.RawMessage
	err := s.db.QueryRow(ctx, `
		SELECT jsonb_build_object(
			'username',w.shopper_id,
			'balanceCents',balance_cents,
			'topUps',COALESCE((SELECT jsonb_agg(jsonb_build_object(
				'id',t.id,'shopRef',t.id,'paymentId',operator_id,'amountCents',amount_cents,
				'status',status,'createdAt',created_at,'finalizedAt',finalized_at)
				ORDER BY created_at DESC,t.id) FROM top_ups t WHERE t.shopper_id=w.shopper_id),'[]'),
			'orders',COALESCE((SELECT jsonb_agg(jsonb_build_object(
				'id',o.id,'amountCents',price_cents,'status',status,'createdAt',created_at,'paidAt',paid_at)
				ORDER BY created_at DESC,o.id) FROM orders o WHERE o.shopper_id=w.shopper_id),'[]'),
			'attempts',COALESCE((SELECT jsonb_agg(jsonb_build_object(
				'id',a.id,'orderId',a.order_id,'status',outcome,'amountCents',o.price_cents,'createdAt',a.created_at)
				ORDER BY a.created_at DESC,a.id) FROM attempts a JOIN orders o ON a.order_id=o.id WHERE a.shopper_id=w.shopper_id),'[]'),
			'entries',COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
				'id',e.id,'deltaCents',delta_cents,'topUpId',top_up_id,'orderId',order_id,'source',source,
				'runId',run_id,'createdAt',created_at)) ORDER BY created_at DESC,e.id)
				FROM entries e WHERE e.shopper_id=w.shopper_id),'[]')
		) FROM wallets w WHERE w.shopper_id=$1`, username).Scan(&body)
	if err != nil {
		storageError(w)
		return
	}
	writeJSON(w, http.StatusOK, body)
}
