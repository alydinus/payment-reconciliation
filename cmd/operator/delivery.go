package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"math/rand/v2"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

type notification struct {
	registration
	EventID   string    `json:"eventId"`
	PaymentID string    `json:"paymentId"`
	Status    string    `json:"status"`
	UpdatedAt time.Time `json:"updatedAt"`
}

func sign(secret, timestamp string, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(timestamp + "."))
	_, _ = mac.Write(body)
	return hex.EncodeToString(mac.Sum(nil))
}

func (op *operator) autoWorker(ctx context.Context) {
	ticker := time.NewTicker(50 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			for range 50 {
				tx, err := op.db.Begin(ctx)
				if err != nil {
					break
				}
				var ref string
				err = tx.QueryRow(ctx, `SELECT shop_ref FROM operator_payments
                    WHERE auto_at<=now() ORDER BY auto_at LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&ref)
				if err == nil {
					_, err = setTerminal(ctx, tx, ref, "confirmed", "immediate")
				}
				if err == nil {
					err = tx.Commit(ctx)
				}
				if err != nil {
					_ = tx.Rollback(ctx)
					if !errors.Is(err, pgx.ErrNoRows) && ctx.Err() == nil {
						log.Print("operator auto confirmation failed")
					}
					break
				}
			}
		}
	}
}

func (op *operator) claim(ctx context.Context, lease string) (n notification, attempts int, err error) {
	err = op.db.QueryRow(ctx, `WITH expired AS (
        UPDATE operator_events SET state='exhausted', lease_id=NULL
        WHERE state='queued' AND attempts=4 AND available_at<=now()
    ), job AS (
        SELECT event_id FROM operator_events WHERE state='queued' AND attempts<4 AND available_at<=now()
        ORDER BY available_at,event_id LIMIT 1 FOR UPDATE SKIP LOCKED
    ), claimed AS (
        UPDATE operator_events e SET available_at=now()+interval '5 seconds', lease_id=$1, attempts=e.attempts+1
        FROM job WHERE e.event_id=job.event_id RETURNING e.event_id,e.payment_id,e.attempts
    ) SELECT c.event_id,c.attempts,p.shop_ref,p.shopper_ref,p.amount_cents,p.currency,p.payment_id,p.status,p.updated_at
      FROM claimed c JOIN operator_payments p USING(payment_id)`, lease).
		Scan(&n.EventID, &attempts, &n.ShopRef, &n.ShopperRef, &n.AmountCents, &n.Currency, &n.PaymentID, &n.Status, &n.UpdatedAt)
	n.UpdatedAt = n.UpdatedAt.UTC()
	return
}

func (op *operator) deliver(ctx context.Context, n notification) (int, error) {
	body, err := json.Marshal(n)
	if err != nil {
		return 0, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, op.shopURL+"/webhooks/operator", bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	timestamp := strconv.FormatInt(time.Now().Unix(), 10)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+op.token)
	req.Header.Set("X-Timestamp", timestamp)
	req.Header.Set("X-Signature", sign(op.secret, timestamp, body))
	res, err := op.client.Do(req)
	if err != nil {
		return 0, err
	}
	_ = res.Body.Close()
	return res.StatusCode, nil
}

func (op *operator) deliveryWorker(ctx context.Context) {
	ticker := time.NewTicker(50 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			for range 50 {
				lease := uuid()
				n, attempts, err := op.claim(ctx, lease)
				if err != nil {
					if !errors.Is(err, pgx.ErrNoRows) && ctx.Err() == nil {
						log.Print("operator delivery claim failed")
					}
					break
				}
				status, sendErr := op.deliver(ctx, n)
				state := "exhausted"
				delay := time.Duration(0)
				switch {
				case status >= 200 && status < 300:
					state = "delivered"
				case attempts < 4 && (sendErr != nil || status >= 500):
					state = "queued"
					delay = time.Duration(100<<uint(attempts-1))*time.Millisecond + time.Duration(rand.IntN(50))*time.Millisecond
				}
				tag, err := op.db.Exec(ctx, `UPDATE operator_events SET state=$3,lease_id=NULL,available_at=now()+$4::bigint*interval '1 millisecond'
                    WHERE event_id=$1 AND lease_id=$2`, n.EventID, lease, state, delay.Milliseconds())
				if ctx.Err() == nil {
					log.Printf("operator delivery event=%s payment=%s attempt=%d status=%d state=%s persisted=%t", n.EventID, n.PaymentID, attempts, status, state, err == nil && tag.RowsAffected() == 1)
				}
			}
		}
	}
}
