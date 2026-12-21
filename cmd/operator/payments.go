package main

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

type registration struct {
	ShopRef     string `json:"shopRef"`
	ShopperRef  string `json:"shopperRef"`
	AmountCents int64  `json:"amountCents"`
	Currency    string `json:"currency"`
}

type payment struct {
	registration
	PaymentID string    `json:"paymentId"`
	Status    string    `json:"status"`
	UpdatedAt time.Time `json:"updatedAt"`
	Sequence  int64     `json:"sequence"`
	Delivery  string    `json:"delivery,omitempty"`
}

const columns = "shop_ref, shopper_ref, amount_cents, currency, payment_id, status, updated_at, sequence, delivery"

func readPayment(row pgx.Row) (p payment, err error) {
	err = row.Scan(&p.ShopRef, &p.ShopperRef, &p.AmountCents, &p.Currency, &p.PaymentID, &p.Status, &p.UpdatedAt, &p.Sequence, &p.Delivery)
	p.UpdatedAt = p.UpdatedAt.UTC()
	return
}

func (op *operator) register(w http.ResponseWriter, r *http.Request) {
	var input registration
	if !decode(w, r, &input) {
		return
	}
	if input.ShopRef == "" {
		input.ShopRef = r.PathValue("shopRef")
	}
	if input.ShopRef != r.PathValue("shopRef") || !validUUID(input.ShopRef) || !validUUID(input.ShopperRef) || input.AmountCents < 1 || input.AmountCents > 1000000 || input.Currency != "USD" {
		problem(w, 400, "invalid_input")
		return
	}
	ctx := r.Context()
	tx, err := op.db.Begin(ctx)
	if err != nil {
		unavailable(w)
		return
	}
	defer tx.Rollback(ctx)

	// Serialize inserts so that creation sequences become visible in commit order.
	var auto bool
	if err = tx.QueryRow(ctx, "SELECT auto FROM operator_config WHERE singleton FOR UPDATE").Scan(&auto); err != nil {
		unavailable(w)
		return
	}
	p, err := readPayment(tx.QueryRow(ctx, "SELECT "+columns+" FROM operator_payments WHERE shop_ref=$1", input.ShopRef))
	status := 200
	if errors.Is(err, pgx.ErrNoRows) {
		var autoAt *time.Time
		if auto {
			due := time.Now().Add(op.autoDelay)
			autoAt = &due
		}
		p, err = readPayment(tx.QueryRow(ctx, `INSERT INTO operator_payments(shop_ref,shopper_ref,amount_cents,currency,payment_id,auto_at)
            VALUES($1,$2,$3,$4,$5,$6) RETURNING `+columns, input.ShopRef, input.ShopperRef, input.AmountCents, input.Currency, uuid(), autoAt))
		status = 201
	}
	if err != nil {
		unavailable(w)
		return
	}
	if p.registration != input {
		problem(w, 409, "registration_conflict")
		return
	}
	if tx.Commit(ctx) != nil {
		unavailable(w)
		return
	}
	respond(w, status, p)
}

type page struct {
	Payments []payment `json:"payments"`
	Next     int64     `json:"next"`
	Upper    int64     `json:"upper"`
}

func (op *operator) list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	cursor := func(key string, fallback int64) (int64, error) {
		if !q.Has(key) {
			return fallback, nil
		}
		return strconv.ParseInt(q.Get(key), 10, 64)
	}
	after, aErr := cursor("after", 0)
	upper, uErr := cursor("upper", 0)
	limit, lErr := cursor("limit", 50)
	if aErr != nil || uErr != nil || lErr != nil || after < 0 || upper < 0 || (q.Has("upper") && after > upper) || limit < 1 || limit > 500 {
		problem(w, 400, "invalid_cursor")
		return
	}
	if !q.Has("upper") || (upper == 0 && after == 0) {
		if op.db.QueryRow(r.Context(), "SELECT coalesce(max(sequence),0) FROM operator_payments").Scan(&upper) != nil {
			unavailable(w)
			return
		}
		if after > upper {
			problem(w, 400, "invalid_cursor")
			return
		}
	}
	result := page{Payments: make([]payment, 0), Upper: upper}
	rows, err := op.db.Query(r.Context(), "SELECT "+columns+" FROM operator_payments WHERE sequence>$1 AND sequence<=$2 ORDER BY sequence LIMIT $3", after, upper, limit+1)
	if err != nil {
		unavailable(w)
		return
	}
	defer rows.Close()
	for rows.Next() {
		p, err := readPayment(rows)
		if err != nil {
			unavailable(w)
			return
		}
		if len(result.Payments) == int(limit) {
			result.Next = result.Payments[len(result.Payments)-1].Sequence
			break
		}
		result.Payments = append(result.Payments, p)
	}
	if rows.Err() != nil {
		unavailable(w)
		return
	}
	respond(w, 200, result)
}

func (op *operator) demoList(w http.ResponseWriter, r *http.Request) {
	rows, err := op.db.Query(r.Context(), "SELECT "+columns+" FROM operator_payments ORDER BY sequence DESC")
	if err != nil {
		unavailable(w)
		return
	}
	defer rows.Close()
	payments := make([]payment, 0)
	for rows.Next() {
		p, err := readPayment(rows)
		if err != nil {
			unavailable(w)
			return
		}
		payments = append(payments, p)
	}
	if rows.Err() != nil {
		unavailable(w)
		return
	}
	var auto bool
	if op.db.QueryRow(r.Context(), "SELECT auto FROM operator_config WHERE singleton").Scan(&auto) != nil {
		unavailable(w)
		return
	}
	mode := "manual"
	if auto {
		mode = "auto"
	}
	respond(w, 200, map[string]any{"payments": payments, "mode": mode})
}

func (op *operator) mode(w http.ResponseWriter, r *http.Request) {
	var input struct{ Mode string }
	if !decode(w, r, &input) {
		return
	}
	if input.Mode != "auto" && input.Mode != "manual" {
		problem(w, 400, "invalid_mode")
		return
	}
	if _, err := op.db.Exec(r.Context(), "UPDATE operator_config SET auto=$1 WHERE singleton", input.Mode == "auto"); err != nil {
		unavailable(w)
		return
	}
	respond(w, 200, input)
}

func terminal(status string) bool { return status == "confirmed" || status == "failed" }

func (op *operator) finalize(w http.ResponseWriter, r *http.Request) {
	var input struct {
		Status   string
		Delivery string
	}
	if !decode(w, r, &input) {
		return
	}
	ref := r.PathValue("shopRef")
	if !validUUID(ref) || (!terminal(input.Status) && !(input.Status == "" && input.Delivery == "replay")) {
		problem(w, 400, "invalid_input")
		return
	}
	switch input.Delivery {
	case "immediate", "withheld", "dropped", "replay":
	default:
		problem(w, 400, "invalid_delivery")
		return
	}
	ctx := r.Context()
	tx, err := op.db.Begin(ctx)
	if err != nil {
		unavailable(w)
		return
	}
	defer tx.Rollback(ctx)
	p, err := readPayment(tx.QueryRow(ctx, "SELECT "+columns+" FROM operator_payments WHERE shop_ref=$1 FOR UPDATE", ref))
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "not_found")
		return
	}
	if err != nil {
		unavailable(w)
		return
	}
	switch {
	case p.Status == "pending" && input.Delivery != "replay":
		p, err = setTerminal(ctx, tx, ref, input.Status, input.Delivery)
	case terminal(p.Status) && (input.Status == p.Status || input.Status == "") && input.Delivery == "replay" && p.Delivery != "dropped":
		// Release the original withheld event first. Further replays are distinct events.
		tag, releaseErr := tx.Exec(ctx, "UPDATE operator_events SET state='queued',available_at=now() WHERE payment_id=$1 AND state='withheld'", p.PaymentID)
		err = releaseErr
		if err == nil && tag.RowsAffected() == 0 {
			err = enqueue(ctx, tx, p.PaymentID, "immediate")
		}
	case p.Status == input.Status && p.Delivery == input.Delivery:
		// A repeated finalization acknowledges the original decision.
	default:
		problem(w, 409, "invalid_transition")
		return
	}
	if err != nil || tx.Commit(ctx) != nil {
		unavailable(w)
		return
	}
	respond(w, 200, p)
}

func setTerminal(ctx context.Context, tx pgx.Tx, ref, status, delivery string) (payment, error) {
	p, err := readPayment(tx.QueryRow(ctx, `UPDATE operator_payments SET status=$2, delivery=$3, auto_at=NULL, updated_at=now()
        WHERE shop_ref=$1 RETURNING `+columns, ref, status, delivery))
	if err != nil {
		return p, err
	}
	return p, enqueue(ctx, tx, p.PaymentID, delivery)
}

func enqueue(ctx context.Context, tx pgx.Tx, paymentID, delivery string) error {
	state := delivery
	if delivery == "immediate" {
		state = "queued"
	}
	_, err := tx.Exec(ctx, "INSERT INTO operator_events(event_id,payment_id,state) VALUES($1,$2,$3)", uuid(), paymentID, state)
	return err
}
