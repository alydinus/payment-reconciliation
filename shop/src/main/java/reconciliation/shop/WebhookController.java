package reconciliation.shop;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.time.Instant;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import reconciliation.common.ApiException;
import reconciliation.common.Database;
import reconciliation.common.Json;
import reconciliation.common.Replies;
import reconciliation.common.Settings;
import reconciliation.common.Signatures;

/** Receives operator notifications. A 204 means the result is durable, including for duplicates. */
@RestController
class WebhookController {

    record Event(
            String eventId, String shopRef, String shopperRef, String paymentId, long amountCents, String currency,
            String status, Instant updatedAt, long sequence, Instant createdAt, String delivery) {

        ObservedPayment payment() {
            return new ObservedPayment(shopRef, shopperRef, paymentId, amountCents, currency, status, updatedAt,
                    sequence, createdAt, delivery);
        }
    }

    private static final int MAX_BYTES = 16 << 10;
    private static final long FRESHNESS_SECONDS = 300;

    private final Database database;
    private final String secret;

    WebhookController(Pools pools, Settings settings) {
        this.database = pools.main();
        this.secret = settings.required("WEBHOOK_SECRET");
    }

    @PostMapping("/webhooks/operator")
    ResponseEntity<byte[]> receive(HttpServletRequest request) {
        byte[] raw;
        try {
            raw = Json.body(request, MAX_BYTES);
        } catch (Json.InvalidJson e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_body");
        }
        if (!isAuthentic(request.getHeader("X-Timestamp"), request.getHeader("X-Signature"), raw)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "invalid_signature");
        }
        Event event;
        try {
            event = Json.read(raw, Event.class);
        } catch (Json.InvalidJson e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_event");
        }
        if (!References.isUuid(event.eventId())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_event");
        }
        Outcome outcome = Credits.observe(database, event.payment(), null, Duration.ofSeconds(5));
        return switch (outcome) {
            case APPLIED, DUPLICATE -> ResponseEntity.noContent().build();
            case REGISTRATION_PENDING -> Replies.storageUnavailable();
            default -> Replies.error(HttpStatus.CONFLICT, outcome.code());
        };
    }

    private boolean isAuthentic(String timestamp, String signature, byte[] raw) {
        if (timestamp == null || signature == null) {
            return false;
        }
        try {
            long sent = Long.parseLong(timestamp);
            long now = Instant.now().getEpochSecond();
            if (sent < now - FRESHNESS_SECONDS || sent > now + FRESHNESS_SECONDS) {
                return false;
            }
        } catch (NumberFormatException e) {
            return false;
        }
        return Signatures.verify(secret, signature, Signatures.webhook(timestamp, raw));
    }
}
