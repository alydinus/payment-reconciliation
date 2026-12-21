package reconciliation.shop;

import java.time.Duration;
import java.util.Optional;
import org.springframework.dao.DataAccessException;
import org.springframework.transaction.TransactionException;
import reconciliation.common.Database;
import reconciliation.common.Json;
import tools.jackson.databind.JsonNode;

/**
 * One run's pass over the operator's listing. It resumes the page an earlier run did not finish,
 * and a resumed pass is followed by a full one, so older payments are always revisited.
 */
final class Scan {

    private record Progress(long cursor, long upper) {
    }

    /** Ends the scan with a code for the run. Everything committed so far stays. */
    private static final class Stopped extends Exception {
        private Stopped(String code) {
            super(code, null, false, false);
        }
    }

    private final Database database;
    private final OperatorClient operator;
    private final String runId;
    private final long deadline;
    private int scanned;
    private int duplicates;

    Scan(Database database, OperatorClient operator, String runId, long deadline) {
        this.database = database;
        this.operator = operator;
        this.runId = runId;
        this.deadline = deadline;
    }

    int scanned() {
        return scanned;
    }

    int duplicates() {
        return duplicates;
    }

    boolean isOutOfTime() {
        return System.nanoTime() - deadline >= 0;
    }

    private Duration remaining() throws Stopped {
        long nanos = deadline - System.nanoTime();
        if (nanos <= 0) {
            throw new Stopped("scan_timeout");
        }
        return Duration.ofNanos(nanos);
    }

    /** Returns an empty string on success or the reason the scan stopped. */
    String run() {
        try {
            scan();
            return "";
        } catch (Stopped e) {
            return e.getMessage();
        } catch (DataAccessException | TransactionException e) {
            return "storage_unavailable";
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return "interrupted";
        }
    }

    private void scan() throws Stopped, InterruptedException {
        Optional<Progress> saved = database.transact(remaining(), sql ->
                sql.sql("SELECT cursor_value,upper_bound FROM scan_progress WHERE singleton")
                        .query((row, index) -> new Progress(row.getLong(1), row.getLong(2))).optional());
        boolean resumed = saved.isPresent();
        long cursor = saved.map(Progress::cursor).orElse(0L);
        long upper = saved.map(Progress::upper).orElse(0L);
        while (true) {
            OperatorClient.Page page;
            try {
                page = operator.payments(cursor, upper, remaining());
            } catch (OperatorClient.OperatorException e) {
                if (cursor == 0 || e.status() != 400) {
                    throw new Stopped("operator_page_unavailable");
                }
                // The operator no longer accepts the saved position, so start over.
                database.transact(remaining(), sql -> sql.sql("DELETE FROM scan_progress WHERE singleton").update());
                cursor = 0;
                upper = 0;
                resumed = false;
                continue;
            }
            requireProgress(page, cursor, upper);
            long previous = cursor;
            for (JsonNode raw : page.payments()) {
                previous = observe(raw, previous, page);
            }
            save(page);
            cursor = page.next();
            upper = page.upper();
            if (cursor == 0) {
                if (!resumed) {
                    return;
                }
                resumed = false;
                upper = 0;
            }
        }
    }

    private static void requireProgress(OperatorClient.Page page, long cursor, long upper) throws Stopped {
        boolean valid = page.payments() != null && page.payments().isArray() && page.payments().size() <= Reconciler.PAGE_SIZE
                && page.upper() >= cursor && (upper == 0 || page.upper() == upper)
                && (page.next() == 0 || (page.next() > cursor && page.next() < page.upper()));
        if (!valid) {
            throw new Stopped("invalid_cursor");
        }
    }

    /** Applies one record in its own transaction and returns the last sequence seen. */
    private long observe(JsonNode raw, long previous, OperatorClient.Page page) throws Stopped {
        scanned++;
        ObservedPayment payment;
        try {
            payment = Json.convert(raw, ObservedPayment.class);
        } catch (Json.InvalidJson e) {
            // Report the bad record and keep going, so that it cannot hide the ones after it.
            database.transact(remaining(), sql -> sql.sql(
                    "INSERT INTO discrepancies (run_id,shop_ref,payment_id,reason) VALUES (?::uuid,'','','invalid_record')")
                    .param(runId).update());
            return previous;
        }
        long sequence = payment.sequence();
        if (sequence != 0 && (sequence <= previous || sequence > page.upper() || (page.next() != 0 && sequence > page.next()))) {
            throw new Stopped("invalid_cursor");
        }
        if (Credits.observe(database, payment, runId, remaining()) == Outcome.DUPLICATE) {
            duplicates++;
        }
        return sequence == 0 ? previous : sequence;
    }

    /** Records the position after a whole page, so an interrupted page is simply read again. */
    private void save(OperatorClient.Page page) throws Stopped {
        database.transact(remaining(), sql -> {
            sql.sql("UPDATE runs SET scanned=?,duplicates=? WHERE id=?::uuid").params(scanned, duplicates, runId).update();
            if (page.next() == 0) {
                return sql.sql("DELETE FROM scan_progress WHERE singleton").update();
            }
            return sql.sql("""
                    INSERT INTO scan_progress (cursor_value,upper_bound) VALUES (?,?)
                    ON CONFLICT (singleton) DO UPDATE SET cursor_value=excluded.cursor_value,upper_bound=excluded.upper_bound""")
                    .params(page.next(), page.upper()).update();
        });
    }
}
