package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const reconciliationLock int64 = 79100301

// The local gate allows manual requests to fail quickly while a run holds the
// sole coordinator connection. The PostgreSQL lock coordinates shop processes.
func (s *shop) beginRun(ctx context.Context) (string, bool, error) {
	select {
	case s.runGate <- struct{}{}:
	default:
		return s.activeRun(ctx), false, nil
	}
	conn, err := s.coordinatorDB.Acquire(ctx)
	if err != nil {
		<-s.runGate
		return "", false, err
	}
	var locked bool
	err = conn.QueryRow(ctx, "SELECT pg_try_advisory_lock($1)", reconciliationLock).Scan(&locked)
	if err != nil || !locked {
		if err != nil {
			// On an ambiguous lock response, close the session before pooling it.
			closeCtx, cancel := context.WithTimeout(context.Background(), time.Second)
			conn.Conn().Close(closeCtx)
			cancel()
		}
		conn.Release()
		<-s.runGate
		return s.activeRun(ctx), false, err
	}
	var id string
	err = transact(ctx, conn, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE runs SET status='interrupted',finished_at=clock_timestamp(),
			error_code='interrupted' WHERE status='running'`); err != nil {
			return err
		}
		return tx.QueryRow(ctx, "INSERT INTO runs DEFAULT VALUES RETURNING id").Scan(&id)
	})
	if err != nil {
		s.releaseRun(conn)
		return "", false, err
	}
	go s.reconcile(conn, id)
	return id, true, nil
}

func (s *shop) activeRun(ctx context.Context) string {
	var id string
	_ = s.db.QueryRow(ctx, "SELECT id FROM runs WHERE status='running' ORDER BY started_at DESC LIMIT 1").Scan(&id)
	return id
}

func (s *shop) releaseRun(conn *pgxpool.Conn) {
	defer func() { <-s.runGate }()
	defer conn.Release()
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	if _, err := conn.Exec(ctx, "SELECT pg_advisory_unlock($1)", reconciliationLock); err != nil {
		conn.Conn().Close(ctx)
	}
}

func (s *shop) schedule(ctx context.Context) {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		setup, cancel := context.WithTimeout(ctx, 2*time.Second)
		_, _, err := s.beginRun(setup)
		cancel()
		if err != nil && ctx.Err() == nil {
			log.Print("automatic reconciliation could not start")
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *shop) startReconciliation(w http.ResponseWriter, r *http.Request) {
	if err := validateEmptyObject(w, r); err != nil {
		writeError(w, http.StatusBadRequest, "invalid_input")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	id, started, err := s.beginRun(ctx)
	if err != nil {
		storageError(w)
		return
	}
	if !started {
		reply := map[string]string{"error": "run_busy"}
		if id != "" {
			reply["id"] = id
		}
		writeJSON(w, http.StatusConflict, reply)
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]string{"id": id, "status": "running"})
}

type scanPage struct {
	Payments []json.RawMessage `json:"payments"`
	Next     int64             `json:"next"`
	Upper    int64             `json:"upper"`
}

func (s *shop) reconcile(conn *pgxpool.Conn, id string) {
	defer s.releaseRun(conn)
	startedAt := time.Now()
	ctx, cancel := context.WithTimeout(s.root, 25*time.Second)
	defer cancel()
	scanned, duplicates, code := s.scan(ctx, conn, id)
	if s.root.Err() != nil {
		return
	}
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		code = "scan_timeout"
	}
	finish, finishCancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer finishCancel()
	var status string
	var recovered int
	const finalizeRun = `
		UPDATE runs SET finished_at=clock_timestamp(),scanned=$2,duplicates=$3,error_code=NULLIF($4,''),
			status=CASE WHEN $4 <> '' THEN 'failed'
				WHEN EXISTS (SELECT 1 FROM discrepancies WHERE run_id=$1) THEN 'completed_with_issues'
				ELSE 'completed' END
		WHERE id=$1 AND status='running' RETURNING status,(SELECT count(*) FROM entries WHERE run_id=$1)`
	err := conn.QueryRow(finish, finalizeRun,
		id, scanned, duplicates, code).Scan(&status, &recovered)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) && code != "" {
		// Canceling a statement can close the coordinator session. Record the
		// outcome only if another coordinator has not superseded this run.
		fallback, fallbackCancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer fallbackCancel()
		err = s.db.QueryRow(fallback, finalizeRun, id, scanned, duplicates, code).Scan(&status, &recovered)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return
	}
	if err != nil {
		log.Printf("reconciliation id=%s could not record final status", id)
		return
	}
	log.Printf("reconciliation id=%s status=%s scanned=%d duplicates=%d recovered=%d elapsed=%s error=%q",
		id, status, scanned, duplicates, recovered, time.Since(startedAt), code)
}

func (s *shop) scan(ctx context.Context, conn *pgxpool.Conn, id string) (scanned, duplicates int, code string) {
	var cursor, upper int64
	err := conn.QueryRow(ctx, "SELECT cursor_value,upper_bound FROM scan_progress WHERE singleton").Scan(&cursor, &upper)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return 0, 0, "storage_unavailable"
	}
	resumed := err == nil
	for {
		var page scanPage
		path := fmt.Sprintf("/payments?after=%d&limit=50&upper=%d", cursor, upper)
		if err := s.operatorRequest(ctx, http.MethodGet, path, nil, &page); err != nil {
			if cursor != 0 && err == operatorStatus(http.StatusBadRequest) {
				if _, err := conn.Exec(ctx, "DELETE FROM scan_progress WHERE singleton"); err != nil {
					return scanned, duplicates, "storage_unavailable"
				}
				cursor, upper, resumed = 0, 0, false
				continue
			}
			return scanned, duplicates, "operator_page_unavailable"
		}
		if page.Payments == nil || len(page.Payments) > 50 || page.Upper < cursor ||
			(upper != 0 && page.Upper != upper) ||
			(page.Next != 0 && (page.Next <= cursor || page.Next >= page.Upper)) {
			return scanned, duplicates, "invalid_cursor"
		}
		previous := cursor
		for _, raw := range page.Payments {
			var p payment
			scanned++
			if err := decodeJSON(bytes.NewReader(raw), &p); err != nil {
				if _, err := conn.Exec(ctx, `INSERT INTO discrepancies (run_id,shop_ref,payment_id,reason)
					VALUES ($1,'','','invalid_record')`, id); err != nil {
					return scanned, duplicates, "storage_unavailable"
				}
				continue
			}
			if p.Sequence != 0 {
				if p.Sequence <= previous || p.Sequence > page.Upper || (page.Next != 0 && p.Sequence > page.Next) {
					return scanned, duplicates, "invalid_cursor"
				}
				previous = p.Sequence
			}
			outcome, err := s.observe(ctx, conn, p, id)
			if err != nil {
				return scanned, duplicates, "storage_unavailable"
			}
			if outcome == "duplicate" {
				duplicates++
			}
		}
		err = transact(ctx, conn, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, "UPDATE runs SET scanned=$2,duplicates=$3 WHERE id=$1", id, scanned, duplicates); err != nil {
				return err
			}
			if page.Next == 0 {
				_, err := tx.Exec(ctx, "DELETE FROM scan_progress WHERE singleton")
				return err
			}
			_, err := tx.Exec(ctx, `INSERT INTO scan_progress (cursor_value,upper_bound)
				VALUES ($1,$2) ON CONFLICT (singleton) DO UPDATE
				SET cursor_value=excluded.cursor_value,upper_bound=excluded.upper_bound`, page.Next, page.Upper)
			return err
		})
		if err != nil {
			return scanned, duplicates, "storage_unavailable"
		}
		cursor, upper = page.Next, page.Upper
		if cursor == 0 {
			if !resumed {
				return scanned, duplicates, ""
			}
			resumed, upper = false, 0
		}
	}
}

const runProjection = `jsonb_strip_nulls(jsonb_build_object(
	'id',r.id,'status',r.status,'startedAt',r.started_at,'finishedAt',r.finished_at,
	'scanned',r.scanned,'duplicates',r.duplicates,'error',r.error_code,
	'recoveredCount',(SELECT count(*) FROM entries WHERE run_id=r.id),
	'recovered',COALESCE((SELECT jsonb_agg(jsonb_build_object(
		'id',e.id,'topUpId',e.top_up_id,'shopRef',e.top_up_id,'paymentId',t.operator_id,
		'amountCents',e.delta_cents,'deltaCents',e.delta_cents,'createdAt',e.created_at,
		'source',e.source,'runId',e.run_id) ORDER BY e.created_at DESC,e.id)
		FROM entries e JOIN top_ups t ON t.id=e.top_up_id WHERE e.run_id=r.id),'[]'),
	'discrepancies',COALESCE((SELECT jsonb_agg(jsonb_build_object(
		'id',d.id,'shopRef',d.shop_ref,'paymentId',d.payment_id,'reason',d.reason,'createdAt',d.created_at)
		ORDER BY d.created_at DESC,d.id) FROM discrepancies d WHERE d.run_id=r.id),'[]')
))`

// Rejected notifications belong to no run, so the run projection cannot show them.
const notificationIssues = `COALESCE((SELECT jsonb_agg(jsonb_build_object(
	'id',d.id,'shopRef',d.shop_ref,'paymentId',d.payment_id,'reason',d.reason,'createdAt',d.created_at)
	ORDER BY d.created_at DESC,d.id) FROM (SELECT * FROM discrepancies WHERE run_id IS NULL
	ORDER BY created_at DESC,id LIMIT 100) d),'[]')`

// The scheduler adds a run every 30 seconds. Keep the response bounded without
// letting quiet runs push recoveries or problems out of the operator's view.
const listedRuns = `(SELECT id FROM runs ORDER BY started_at DESC,id LIMIT 20)
	UNION (SELECT id FROM runs WHERE status<>'completed' ORDER BY started_at DESC,id LIMIT 20)
	UNION (SELECT run_id FROM entries WHERE run_id IS NOT NULL GROUP BY run_id ORDER BY max(created_at) DESC,run_id LIMIT 50)`

func (s *shop) listRuns(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	var response json.RawMessage
	err := s.db.QueryRow(ctx, `SELECT jsonb_build_object('runs',COALESCE(
		jsonb_agg(`+runProjection+` ORDER BY started_at DESC,id),'[]'),
		'totalRuns',(SELECT count(*) FROM runs),
		'notificationIssues',`+notificationIssues+`) FROM runs r WHERE id IN (`+listedRuns+`)`).Scan(&response)
	if err != nil {
		storageError(w)
		return
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *shop) runDetails(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !uuidPattern.MatchString(id) {
		writeError(w, http.StatusBadRequest, "invalid_input")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	var response json.RawMessage
	err := s.db.QueryRow(ctx, "SELECT "+runProjection+" FROM runs r WHERE id=$1", id).Scan(&response)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		writeError(w, http.StatusNotFound, "run_not_found")
	case err != nil:
		storageError(w)
	default:
		writeJSON(w, http.StatusOK, response)
	}
}
