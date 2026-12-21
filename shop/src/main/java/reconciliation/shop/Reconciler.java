package reconciliation.shop;

import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.transaction.TransactionException;
import reconciliation.common.Database;

/**
 * Finds confirmations the shop missed by reading the operator's own records. At most one run is
 * active across all shop processes.
 */
final class Reconciler implements SmartLifecycle {

    /** @param runId the new run, or the active one if it is known */
    record Start(String runId, boolean started) {
    }

    static final int PAGE_SIZE = 50;
    static final long LOCK = 79100301;
    private static final Duration BUDGET = Duration.ofSeconds(25);
    private static final Duration PERIOD = Duration.ofSeconds(30);
    private static final Logger log = LoggerFactory.getLogger(Reconciler.class);

    private final Pools pools;
    private final OperatorClient operator;
    private final boolean scheduled;
    /**
     * Lets a second request in this process fail at once while a run holds the only coordinator
     * connection. The PostgreSQL lock coordinates separate processes. A semaphore, not a lock,
     * because the thread that finishes a run is not the one that began it.
     */
    private final Semaphore gate = new Semaphore(1);
    private volatile boolean stopping;
    private volatile Thread activeRun;
    private volatile ScheduledExecutorService scheduler;

    Reconciler(Pools pools, OperatorClient operator, boolean scheduled) {
        this.pools = pools;
        this.operator = operator;
        this.scheduled = scheduled;
    }

    /** Starts a run in the background unless one is active somewhere. */
    Start begin(Duration limit) {
        if (!gate.tryAcquire()) {
            return new Start(activeRunId(limit), false);
        }
        Database.Session session;
        try {
            if (stopping) {
                throw new DataAccessResourceFailureException("the service is stopping");
            }
            session = pools.coordinator().openSession();
        } catch (RuntimeException e) {
            gate.release();
            throw e;
        }
        boolean locked;
        try {
            locked = session.database().transact(limit, sql ->
                    sql.sql("SELECT pg_try_advisory_lock(?)").param(LOCK).query(Boolean.class).single());
        } catch (RuntimeException e) {
            // The lock may have been granted, so this session must not be reused.
            session.release(false);
            gate.release();
            throw e;
        }
        if (!locked) {
            session.release(true);
            gate.release();
            return new Start(activeRunId(limit), false);
        }
        String id;
        try {
            id = session.database().transact(limit, sql -> {
                // Only a crashed run can still be running while this process holds the lock.
                sql.sql("""
                        UPDATE runs SET status='interrupted',finished_at=clock_timestamp(),
                        error_code='interrupted' WHERE status='running'""").update();
                return sql.sql("INSERT INTO runs DEFAULT VALUES RETURNING id::text").query(String.class).single();
            });
            activeRun = Thread.ofVirtual().unstarted(() -> reconcile(session, id));
            activeRun.start();
        } catch (RuntimeException e) {
            release(session);
            throw e;
        }
        return new Start(id, true);
    }

    private String activeRunId(Duration limit) {
        try {
            return pools.main().transact(limit, sql -> sql.sql(
                    "SELECT id::text FROM runs WHERE status='running' ORDER BY started_at DESC LIMIT 1")
                    .query(String.class).optional()).orElse(null);
        } catch (DataAccessException | TransactionException e) {
            return null;
        }
    }

    private void release(Database.Session session) {
        boolean unlocked = false;
        try {
            unlocked = session.database().transact(Duration.ofSeconds(1), sql ->
                    sql.sql("SELECT pg_advisory_unlock(?)").param(LOCK).query(Boolean.class).single());
        } catch (DataAccessException | TransactionException e) {
            // Closing the session frees the lock.
        } finally {
            session.release(unlocked);
            gate.release();
        }
    }

    private void reconcile(Database.Session session, String id) {
        try {
            long started = System.nanoTime();
            Scan scan = new Scan(session.database(), operator, id, started + BUDGET.toNanos());
            String error = scan.run();
            if (stopping) {
                // The next start marks this run interrupted, exactly as after a crash.
                return;
            }
            if (scan.isOutOfTime()) {
                error = "scan_timeout";
            }
            finish(session.database(), id, scan, error, Duration.ofNanos(System.nanoTime() - started));
        } catch (RuntimeException e) {
            log.error("reconciliation id={} failed unexpectedly", id, e);
        } finally {
            release(session);
        }
    }

    private void finish(Database database, String id, Scan scan, String error, Duration elapsed) {
        Optional<Finished> result;
        try {
            result = record(database, id, scan, error);
        } catch (DataAccessException | TransactionException e) {
            if (error.isEmpty()) {
                log.warn("reconciliation id={} could not record final status", id);
                return;
            }
            // The failure may have cost the coordinator its connection. The outcome is recorded only
            // if another coordinator has not superseded this run.
            try {
                result = record(pools.main(), id, scan, error);
            } catch (DataAccessException | TransactionException again) {
                log.warn("reconciliation id={} could not record final status", id);
                return;
            }
        }
        result.ifPresent(run -> log.info("reconciliation id={} status={} scanned={} duplicates={} recovered={} elapsed={} error=\"{}\"",
                id, run.status(), scan.scanned(), scan.duplicates(), run.recovered(), elapsed, error));
    }

    private record Finished(String status, int recovered) {
    }

    private static Optional<Finished> record(Database database, String id, Scan scan, String error) {
        return database.transact(Duration.ofSeconds(2), sql -> sql.sql("""
                UPDATE runs SET finished_at=clock_timestamp(),scanned=:scanned,duplicates=:duplicates,error_code=NULLIF(:error,''),
                    status=CASE WHEN :error <> '' THEN 'failed'
                        WHEN EXISTS (SELECT 1 FROM discrepancies WHERE run_id=:id::uuid) THEN 'completed_with_issues'
                        ELSE 'completed' END
                WHERE id=:id::uuid AND status='running'
                RETURNING status,(SELECT count(*) FROM entries WHERE run_id=:id::uuid)""")
                .params(Map.of("id", id, "scanned", scan.scanned(), "duplicates", scan.duplicates(), "error", error))
                .query((row, index) -> new Finished(row.getString(1), row.getInt(2))).optional());
    }

    private void beginScheduled() {
        try {
            begin(Duration.ofSeconds(2));
        } catch (DataAccessException | TransactionException e) {
            if (!stopping) {
                log.warn("automatic reconciliation could not start");
            }
        } catch (RuntimeException e) {
            // An exception that escaped here would silently cancel every later scan.
            log.error("automatic reconciliation failed unexpectedly", e);
        }
    }

    @Override
    public void start() {
        ScheduledExecutorService executor = Executors.newSingleThreadScheduledExecutor(Thread.ofVirtual().factory());
        if (scheduled) {
            executor.scheduleAtFixedRate(this::beginScheduled, 0, PERIOD.toMillis(), TimeUnit.MILLISECONDS);
        }
        scheduler = executor;
    }

    @Override
    public void stop() {
        stopping = true;
        scheduler.shutdownNow();
        Thread run = activeRun;
        if (run != null) {
            run.interrupt();
            try {
                run.join(3000);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        scheduler = null;
    }

    @Override
    public boolean isRunning() {
        return scheduler != null;
    }
}
