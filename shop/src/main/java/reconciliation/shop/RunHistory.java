package reconciliation.shop;

import java.time.Duration;
import java.util.Optional;
import reconciliation.common.Database;

/** Read-only views of reconciliation runs for the operator. */
final class RunHistory {

    private static final Duration LIMIT = Duration.ofSeconds(5);

    private static final String RUN = """
            jsonb_strip_nulls(jsonb_build_object(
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
            ))""";

    /** Rejected notifications belong to no run, so the run view cannot show them. */
    private static final String NOTIFICATION_ISSUES = """
            COALESCE((SELECT jsonb_agg(jsonb_build_object(
                'id',d.id,'shopRef',d.shop_ref,'paymentId',d.payment_id,'reason',d.reason,'createdAt',d.created_at)
                ORDER BY d.created_at DESC,d.id) FROM (SELECT * FROM discrepancies WHERE run_id IS NULL
                ORDER BY created_at DESC,id LIMIT 100) d),'[]')""";

    /**
     * The scheduler adds a run every 30 seconds. This keeps the response bounded without letting
     * quiet runs push recoveries or problems out of the operator's view.
     */
    private static final String LISTED_RUNS = """
            (SELECT id FROM runs ORDER BY started_at DESC,id LIMIT 20)
            UNION (SELECT id FROM runs WHERE status<>'completed' ORDER BY started_at DESC,id LIMIT 20)
            UNION (SELECT run_id FROM entries WHERE run_id IS NOT NULL GROUP BY run_id ORDER BY max(created_at) DESC,run_id LIMIT 50)""";

    private final Database database;

    RunHistory(Database database) {
        this.database = database;
    }

    String list() {
        return database.transact(LIMIT, sql -> sql.sql(
                "SELECT jsonb_build_object('runs',COALESCE(jsonb_agg(" + RUN + " ORDER BY started_at DESC,id),'[]'),"
                        + "'totalRuns',(SELECT count(*) FROM runs),'notificationIssues'," + NOTIFICATION_ISSUES
                        + ")::text FROM runs r WHERE id IN (" + LISTED_RUNS + ")")
                .query(String.class).single());
    }

    Optional<String> find(String id) {
        return database.transact(LIMIT, sql -> sql.sql("SELECT (" + RUN + ")::text FROM runs r WHERE id=?::uuid")
                .param(id).query(String.class).optional());
    }
}
