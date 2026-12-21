package reconciliation.operator;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import reconciliation.common.ApiException;
import reconciliation.common.Database;

/** The operator's durable payments and the notification events they cause. */
final class Payments {

    record Registered(Payment payment, boolean created) {
    }

    record Page(List<Payment> payments, long next, long upper) {
    }

    record Overview(List<Payment> payments, String mode) {
    }

    private static final Duration LIMIT = Duration.ofSeconds(5);
    private static final String COLUMNS =
            "shop_ref, shopper_ref, amount_cents, currency, payment_id, status, updated_at, sequence, delivery";

    private final Database database;
    private final Duration autoDelay;

    Payments(Database database, Duration autoDelay) {
        this.database = database;
        this.autoDelay = autoDelay;
    }

    boolean isAvailable() {
        return database.transact(Duration.ofSeconds(2), sql -> sql.sql("SELECT 1").query(Integer.class).single()) == 1;
    }

    /** Creates the payment once. Repeating the same registration returns it, changing it is a conflict. */
    Registered register(Registration input) {
        return database.transact(LIMIT, sql -> {
            // Serialize inserts so that creation sequences become visible in commit order.
            boolean auto = sql.sql("SELECT auto FROM operator_config WHERE singleton FOR UPDATE").query(Boolean.class).single();
            Optional<Payment> existing = sql.sql("SELECT " + COLUMNS + " FROM operator_payments WHERE shop_ref=?::uuid")
                    .param(input.shopRef()).query(Payments::read).optional();
            if (existing.isPresent()) {
                if (!existing.get().matches(input)) {
                    throw new ApiException(HttpStatus.CONFLICT, "registration_conflict");
                }
                return new Registered(existing.get(), false);
            }
            Payment created = sql.sql("""
                    INSERT INTO operator_payments(shop_ref,shopper_ref,amount_cents,currency,payment_id,auto_at)
                    VALUES(?::uuid,?::uuid,?,?,?,CASE WHEN ? THEN clock_timestamp()+?*interval '1 millisecond' END)
                    RETURNING\s""" + COLUMNS)
                    .params(input.shopRef(), input.shopperRef(), input.amountCents(), input.currency(),
                            UUID.randomUUID(), auto, autoDelay.toMillis())
                    .query(Payments::read).single();
            return new Registered(created, true);
        });
    }

    /** Reads one page in creation order. A missing upper bound is fixed at the newest payment. */
    Page list(long after, Long requestedUpper, int limit) {
        return database.transact(LIMIT, sql -> {
            long upper = requestedUpper != null && (requestedUpper != 0 || after != 0) ? requestedUpper
                    : sql.sql("SELECT coalesce(max(sequence),0) FROM operator_payments").query(Long.class).single();
            if (after > upper) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_cursor");
            }
            List<Payment> found = sql.sql("SELECT " + COLUMNS
                            + " FROM operator_payments WHERE sequence>? AND sequence<=? ORDER BY sequence LIMIT ?")
                    .params(after, upper, limit + 1).query(Payments::read).list();
            boolean more = found.size() > limit;
            List<Payment> page = more ? found.subList(0, limit) : found;
            return new Page(page, more ? page.getLast().sequence() : 0, upper);
        });
    }

    Overview overview() {
        return database.transact(LIMIT, sql -> new Overview(
                sql.sql("SELECT " + COLUMNS + " FROM operator_payments ORDER BY sequence DESC").query(Payments::read).list(),
                sql.sql("SELECT auto FROM operator_config WHERE singleton").query(Boolean.class).single() ? "auto" : "manual"));
    }

    void setAutomatic(boolean automatic) {
        database.transact(LIMIT, sql -> sql.sql("UPDATE operator_config SET auto=? WHERE singleton").param(automatic).update());
    }

    /** Applies a demo decision. An empty status is only valid with a replay of the existing outcome. */
    Payment decide(String shopRef, String status, String delivery) {
        return database.transact(LIMIT, sql -> {
            Payment payment = sql.sql("SELECT " + COLUMNS + " FROM operator_payments WHERE shop_ref=?::uuid FOR UPDATE")
                    .param(shopRef).query(Payments::read).optional()
                    .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "not_found"));
            boolean replay = delivery.equals("replay");
            if (payment.status().equals("pending") && !replay) {
                return finish(sql, shopRef, status, delivery);
            }
            if (payment.isTerminal() && (status.isEmpty() || status.equals(payment.status()))
                    && replay && !payment.delivery().equals("dropped")) {
                // Release the original withheld event first. Further replays are distinct events.
                int released = sql.sql("""
                        UPDATE operator_events SET state='queued',available_at=now()
                        WHERE payment_id=?::uuid AND state='withheld'""").param(payment.paymentId()).update();
                if (released == 0) {
                    enqueue(sql, payment.paymentId(), "queued");
                }
                return payment;
            }
            if (payment.status().equals(status) && payment.delivery().equals(delivery)) {
                // A repeated finalization acknowledges the original decision.
                return payment;
            }
            throw new ApiException(HttpStatus.CONFLICT, "invalid_transition");
        });
    }

    /** Confirms one payment whose automatic delay has passed. Returns false when none is due. */
    boolean confirmNextDue() {
        return database.transact(LIMIT, sql -> {
            Optional<String> due = sql.sql("""
                    SELECT shop_ref::text FROM operator_payments
                    WHERE auto_at<=now() ORDER BY auto_at LIMIT 1 FOR UPDATE SKIP LOCKED""").query(String.class).optional();
            due.ifPresent(shopRef -> finish(sql, shopRef, "confirmed", "immediate"));
            return due.isPresent();
        });
    }

    private static Payment finish(JdbcClient sql, String shopRef, String status, String delivery) {
        Payment payment = sql.sql("""
                UPDATE operator_payments SET status=?, delivery=?, auto_at=NULL, updated_at=now()
                WHERE shop_ref=?::uuid RETURNING\s""" + COLUMNS)
                .params(status, delivery, shopRef).query(Payments::read).single();
        enqueue(sql, payment.paymentId(), delivery.equals("immediate") ? "queued" : delivery);
        return payment;
    }

    private static void enqueue(JdbcClient sql, String paymentId, String state) {
        sql.sql("INSERT INTO operator_events(event_id,payment_id,state) VALUES(?,?::uuid,?)")
                .params(UUID.randomUUID(), paymentId, state).update();
    }

    static Payment read(ResultSet row, int index) throws SQLException {
        return new Payment(row.getString("shop_ref"), row.getString("shopper_ref"), row.getLong("amount_cents"),
                row.getString("currency"), row.getString("payment_id"), row.getString("status"),
                row.getObject("updated_at", OffsetDateTime.class).toInstant(), row.getLong("sequence"), row.getString("delivery"));
    }
}
