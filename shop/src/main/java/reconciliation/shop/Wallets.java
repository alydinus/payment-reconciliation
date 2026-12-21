package reconciliation.shop;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Optional;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import reconciliation.common.ApiException;
import reconciliation.common.Database;

/** Top-up intents, order payments and the account view, each as one transaction. */
final class Wallets {

    record TopUp(String id, String shopRef, long amountCents, String status, Instant createdAt) {
    }

    record StartedTopUp(TopUp topUp, boolean created, boolean registered) {
    }

    record Attempt(String id, String orderId, String status,
                   @JsonInclude(JsonInclude.Include.NON_NULL) String error, Instant createdAt) {
        static Attempt of(String id, String orderId, String outcome, Instant createdAt) {
            return new Attempt(id, orderId, outcome, outcome.equals("paid") ? null : outcome, createdAt);
        }
    }

    private record Order(long priceCents, String status) {
    }

    private static final Duration LIMIT = Duration.ofSeconds(5);

    private final Database database;

    Wallets(Database database) {
        this.database = database;
    }

    /** Stores the intent before anyone calls the operator. Repeating a key returns the first intent. */
    StartedTopUp startTopUp(String username, String key, long amountCents) {
        return database.transact(LIMIT, sql -> {
            boolean created = sql.sql("""
                    INSERT INTO top_ups (shopper_id, intent_key, amount_cents, next_attempt_at)
                    VALUES (?,?::uuid,?,clock_timestamp() + interval '3 seconds')
                    ON CONFLICT (shopper_id,intent_key) DO NOTHING""").params(username, key, amountCents).update() == 1;
            return sql.sql("""
                    SELECT id::text,amount_cents,status,created_at,operator_id IS NOT NULL
                    FROM top_ups WHERE shopper_id=? AND intent_key=?::uuid""").params(username, key)
                    .query((row, index) -> new StartedTopUp(
                            new TopUp(row.getString(1), row.getString(1), row.getLong(2), row.getString(3),
                                    row.getObject(4, OffsetDateTime.class).toInstant()),
                            created, row.getBoolean(5)))
                    .single();
        });
    }

    /**
     * Decides one payment intent. The locked wallet row orders every payment of a shopper, so two
     * requests can never both spend the same balance. Business rejections are stored too, which
     * makes each key replayable.
     */
    Attempt pay(String username, String key, String orderId) {
        return database.transact(LIMIT, sql -> {
            long balance = sql.sql("SELECT balance_cents FROM wallets WHERE shopper_id=? FOR UPDATE")
                    .param(username).query(Long.class).single();
            Optional<Attempt> earlier = sql.sql("""
                    SELECT id::text,order_id::text,outcome,created_at FROM attempts
                    WHERE shopper_id=? AND intent_key=?::uuid""").params(username, key)
                    .query((row, index) -> Attempt.of(row.getString(1), row.getString(2), row.getString(3),
                            row.getObject(4, OffsetDateTime.class).toInstant()))
                    .optional();
            if (earlier.isPresent()) {
                if (!earlier.get().orderId().equals(orderId)) {
                    throw new ApiException(HttpStatus.CONFLICT, "key_conflict");
                }
                return earlier.get();
            }
            Order order = sql.sql("SELECT price_cents,status FROM orders WHERE shopper_id=? AND id=?::uuid FOR UPDATE")
                    .params(username, orderId)
                    .query((row, index) -> new Order(row.getLong(1), row.getString(2))).optional()
                    .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "order_not_found"));
            String outcome;
            if (order.status().equals("paid")) {
                outcome = "already_paid";
            } else if (balance < order.priceCents()) {
                outcome = "insufficient_funds";
            } else {
                outcome = "paid";
                int debited = sql.sql("UPDATE wallets SET balance_cents=balance_cents-? WHERE shopper_id=? AND balance_cents >= ?")
                        .params(order.priceCents(), username, order.priceCents()).update();
                if (debited != 1) {
                    throw new DataIntegrityViolationException("a locked wallet changed before its debit");
                }
                sql.sql("""
                        INSERT INTO entries (shopper_id,delta_cents,order_id,source,created_at)
                        VALUES (?,?,?::uuid,'order',clock_timestamp())""")
                        .params(username, -order.priceCents(), orderId).update();
                sql.sql("UPDATE orders SET status='paid',paid_at=clock_timestamp() WHERE id=?::uuid").param(orderId).update();
            }
            return sql.sql("""
                    INSERT INTO attempts (shopper_id,intent_key,order_id,outcome,created_at)
                    VALUES (?,?::uuid,?::uuid,?,clock_timestamp()) RETURNING id::text,created_at""")
                    .params(username, key, orderId, outcome)
                    .query((row, index) -> Attempt.of(row.getString(1), orderId, outcome,
                            row.getObject(2, OffsetDateTime.class).toInstant()))
                    .single();
        });
    }

    /** One statement, so the balance and its history come from the same snapshot. */
    String account(String username) {
        return database.transact(LIMIT, sql -> sql.sql("""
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
                )::text FROM wallets w WHERE w.shopper_id=?""").param(username).query(String.class).single());
    }
}
