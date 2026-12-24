package reconciliation.shop;

import java.time.Duration;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import reconciliation.common.Database;

/** The only path that turns an operator confirmation into spendable money. */
final class Credits {

    private record StoredTopUp(String username, String currency, String status, long amountCents, String operatorId) {
    }

    /**
     * How long a scan accepts that a registration is still under way. The first call to the operator
     * and the binding of its reply normally end well within it. Under heavy overload they may not, and
     * then a run reports the payment although a later one credits it.
     */
    private static final int REGISTRATION_GRACE_SECONDS = 10;

    private Credits() {
    }

    /**
     * Applies one observation in one transaction. The locked top-up row decides whether this
     * observation is the first, so the credit, its source and the new status commit together or not
     * at all.
     *
     * @param runId the reconciliation run that made the observation, or null for a notification
     */
    static Outcome observe(Database database, ObservedPayment payment, String runId, Duration limit) {
        return database.transact(limit, sql -> {
            Outcome outcome = apply(sql, payment, runId);
            boolean reported = switch (outcome) {
                case APPLIED, DUPLICATE -> false;
                // A notification that beats the registration is retried, so only a scan reports it.
                case REGISTRATION_PENDING -> runId != null && isRegistrationOverdue(sql, payment.shopRef());
                default -> true;
            };
            if (reported) {
                sql.sql("INSERT INTO discrepancies (run_id,shop_ref,payment_id,reason) VALUES (?::uuid,?,?,?)")
                        .params(runId, References.orEmpty(payment.shopRef()), References.orEmpty(payment.paymentId()), outcome.code())
                        .update();
            }
            return outcome;
        });
    }

    private static boolean isRegistrationOverdue(JdbcClient sql, String shopRef) {
        return sql.sql("SELECT created_at < clock_timestamp() - make_interval(secs => ?) FROM top_ups WHERE id=?::uuid")
                .params(REGISTRATION_GRACE_SECONDS, shopRef).query(Boolean.class).single();
    }

    private static Outcome apply(JdbcClient sql, ObservedPayment payment, String runId) {
        if (!References.isUuid(payment.shopRef()) || !References.isUuid(payment.paymentId())) {
            return Outcome.INVALID_REFERENCE;
        }
        Optional<StoredTopUp> found = sql.sql("""
                SELECT shopper_id,currency,status,amount_cents,operator_id::text
                FROM top_ups WHERE id=?::uuid FOR UPDATE""")
                .param(payment.shopRef())
                .query((row, index) -> new StoredTopUp(
                        row.getString(1), row.getString(2), row.getString(3), row.getLong(4), row.getString(5)))
                .optional();
        if (found.isEmpty()) {
            return Outcome.UNKNOWN_REFERENCE;
        }
        StoredTopUp topUp = found.get();
        Outcome refusal = refuse(topUp, payment);
        if (refusal != null) {
            return refusal;
        }
        if (payment.status().equals("confirmed")) {
            sql.sql("UPDATE wallets SET balance_cents=balance_cents+? WHERE shopper_id=?")
                    .params(topUp.amountCents(), topUp.username()).update();
            sql.sql("""
                    INSERT INTO entries (shopper_id,delta_cents,top_up_id,source,run_id,created_at)
                    VALUES (?,?,?::uuid,?,?::uuid,clock_timestamp())""")
                    .params(topUp.username(), topUp.amountCents(), payment.shopRef(),
                            runId == null ? "notification" : "reconciliation", runId)
                    .update();
        }
        sql.sql("UPDATE top_ups SET status=?,finalized_at=clock_timestamp() WHERE id=?::uuid")
                .params(payment.status(), payment.shopRef()).update();
        return Outcome.APPLIED;
    }

    /** Returns why the observation changes nothing, or null when it finalizes the pending top-up. */
    private static Outcome refuse(StoredTopUp topUp, ObservedPayment payment) {
        if (!payment.shopperRef().equals(References.shopper(topUp.username()))) {
            return Outcome.OWNER_MISMATCH;
        }
        if (!payment.currency().equals(topUp.currency())) {
            return Outcome.CURRENCY_MISMATCH;
        }
        if (payment.amountCents() != topUp.amountCents()) {
            return Outcome.AMOUNT_MISMATCH;
        }
        boolean pending = payment.status().equals("pending");
        if (!pending && !payment.status().equals("confirmed") && !payment.status().equals("failed")) {
            return Outcome.INVALID_STATUS;
        }
        if (topUp.operatorId() == null) {
            return Outcome.REGISTRATION_PENDING;
        }
        if (!payment.paymentId().equalsIgnoreCase(topUp.operatorId())) {
            return Outcome.PAYMENT_MISMATCH;
        }
        if (pending || payment.status().equals(topUp.status())) {
            return Outcome.DUPLICATE;
        }
        return topUp.status().equals("pending") ? null : Outcome.TERMINAL_CONFLICT;
    }
}
