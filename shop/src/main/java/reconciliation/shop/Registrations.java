package reconciliation.shop;

import java.time.Duration;
import java.util.Optional;
import org.springframework.dao.DataAccessException;
import org.springframework.transaction.TransactionException;
import reconciliation.common.Database;
import reconciliation.common.Workers;

/** Announces top-ups to the operator and binds the payment ID it assigns. */
final class Registrations implements Workers.Loop {

    private record Due(String id, String username, long amountCents) {
    }

    private static final Duration LIMIT = Duration.ofSeconds(4);

    private final Database retries;
    private final OperatorClient operator;

    Registrations(Database retries, OperatorClient operator) {
        this.retries = retries;
        this.operator = operator;
    }

    /**
     * Returns false if the outcome is uncertain, in which case a worker repeats the registration.
     * The operator call runs outside any transaction, and a different binding is never overwritten.
     */
    boolean register(Database database, String id, String username, long amountCents) {
        try {
            String paymentId = operator.register(id, username, amountCents);
            return database.transact(LIMIT, sql -> sql.sql("""
                    UPDATE top_ups SET operator_id=?::uuid
                    WHERE id=?::uuid AND (operator_id IS NULL OR operator_id=?::uuid)""")
                    .params(paymentId, id, paymentId).update()) == 1;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        } catch (OperatorClient.OperatorException | DataAccessException | TransactionException e) {
            return false;
        }
    }

    @Override
    public void run() throws InterruptedException {
        while (!Thread.currentThread().isInterrupted()) {
            if (!retryNext()) {
                Thread.sleep(250);
            }
        }
    }

    /** Takes the longest waiting registration and schedules its next attempt before making this one. */
    private boolean retryNext() {
        Optional<Due> next;
        try {
            next = retries.transact(LIMIT, sql -> sql.sql("""
                    WITH due AS (
                        SELECT id FROM top_ups WHERE operator_id IS NULL AND next_attempt_at <= clock_timestamp()
                        ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
                    )
                    UPDATE top_ups SET next_attempt_at=clock_timestamp() +
                        make_interval(secs => 4 + (1 << LEAST(registration_attempts,5))),
                        registration_attempts=registration_attempts+1
                    FROM due WHERE top_ups.id=due.id
                    RETURNING top_ups.id::text,shopper_id,amount_cents""")
                    .query((row, index) -> new Due(row.getString(1), row.getString(2), row.getLong(3))).optional());
        } catch (DataAccessException | TransactionException e) {
            return false;
        }
        next.ifPresent(due -> register(retries, due.id(), due.username(), due.amountCents()));
        return next.isPresent();
    }
}
