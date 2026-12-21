package reconciliation.operator;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpRequest;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import reconciliation.common.Database;
import reconciliation.common.Json;
import reconciliation.common.Outbound;
import reconciliation.common.Signatures;
import reconciliation.common.Workers;

/**
 * Sends queued notifications, each at most four times. Taking a job leases it and counts the attempt
 * first, so a worker that dies or cannot record the result never causes a fifth send.
 */
final class Delivery implements Workers.Loop {

    record Job(Notification notification, int attempt, UUID lease) {
    }

    private static final Logger log = LoggerFactory.getLogger(Delivery.class);
    private static final Duration LIMIT = Duration.ofSeconds(5);
    private static final int MAX_ATTEMPTS = 4;
    private static final int MAX_REPLY_BYTES = 128 << 10;

    private final Database database;
    private final Outbound outbound;
    private final String shopUrl;
    private final String token;
    private final String secret;

    Delivery(Database database, Outbound outbound, String shopUrl, String token, String secret) {
        this.database = database;
        this.outbound = outbound;
        this.shopUrl = shopUrl;
        this.token = token;
        this.secret = secret;
    }

    @Override
    public void run() throws InterruptedException {
        while (true) {
            Thread.sleep(50);
            try {
                for (int i = 0; i < 50; i++) {
                    Optional<Job> job = claim();
                    if (job.isEmpty()) {
                        break;
                    }
                    complete(job.get(), send(job.get().notification()));
                }
            } catch (RuntimeException e) {
                if (Thread.currentThread().isInterrupted()) {
                    return;
                }
                log.warn("operator delivery failed: {}", e.getClass().getSimpleName());
            }
        }
    }

    /** Leases the next due event for five seconds and retires events whose last lease expired. */
    Optional<Job> claim() {
        UUID lease = UUID.randomUUID();
        return database.transact(LIMIT, sql -> sql.sql("""
                WITH expired AS (
                    UPDATE operator_events SET state='exhausted', lease_id=NULL
                    WHERE state='queued' AND attempts=4 AND available_at<=now()
                ), job AS (
                    SELECT event_id FROM operator_events WHERE state='queued' AND attempts<4 AND available_at<=now()
                    ORDER BY available_at,event_id LIMIT 1 FOR UPDATE SKIP LOCKED
                ), claimed AS (
                    UPDATE operator_events e SET available_at=now()+interval '5 seconds', lease_id=?, attempts=e.attempts+1
                    FROM job WHERE e.event_id=job.event_id RETURNING e.event_id,e.payment_id,e.attempts
                ) SELECT c.event_id,c.attempts,p.shop_ref,p.shopper_ref,p.amount_cents,p.currency,p.payment_id,p.status,p.updated_at
                  FROM claimed c JOIN operator_payments p USING(payment_id)""")
                .param(lease)
                .query((row, index) -> new Job(new Notification(
                        row.getString("shop_ref"), row.getString("shopper_ref"), row.getLong("amount_cents"),
                        row.getString("currency"), row.getString("event_id"), row.getString("payment_id"),
                        row.getString("status"), row.getObject("updated_at", OffsetDateTime.class).toInstant()),
                        row.getInt("attempts"), lease))
                .optional());
    }

    /** Returns the shop's status, or 0 when no response arrived. */
    private int send(Notification notification) throws InterruptedException {
        byte[] body = Json.write(notification);
        String timestamp = Long.toString(Instant.now().getEpochSecond());
        HttpRequest request = HttpRequest.newBuilder(URI.create(shopUrl + "/webhooks/operator"))
                .header("Content-Type", "application/json")
                .header("Authorization", "Bearer " + token)
                .header("X-Timestamp", timestamp)
                .header("X-Signature", Signatures.sign(secret, Signatures.webhook(timestamp, body)))
                .POST(HttpRequest.BodyPublishers.ofByteArray(body)).build();
        try {
            return outbound.send(request, Outbound.TIMEOUT, MAX_REPLY_BYTES).statusCode();
        } catch (IOException e) {
            return 0;
        }
    }

    private void complete(Job job, int status) {
        String state = "exhausted";
        long delay = 0;
        if (status >= 200 && status < 300) {
            state = "delivered";
        } else if (job.attempt() < MAX_ATTEMPTS && (status == 0 || status >= 500)) {
            state = "queued";
            delay = (100L << (job.attempt() - 1)) + ThreadLocalRandom.current().nextInt(50);
        }
        String result = state;
        long wait = delay;
        // Another worker may hold a newer lease by now. Its outcome must not be overwritten.
        int persisted = database.transact(LIMIT, sql -> sql.sql("""
                UPDATE operator_events SET state=?,lease_id=NULL,available_at=now()+?*interval '1 millisecond'
                WHERE event_id=?::uuid AND lease_id=?""")
                .params(result, wait, job.notification().eventId(), job.lease()).update());
        log.info("operator delivery event={} payment={} attempt={} status={} state={} persisted={}",
                job.notification().eventId(), job.notification().paymentId(), job.attempt(), status, result, persisted == 1);
    }
}
