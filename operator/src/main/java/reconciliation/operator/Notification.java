package reconciliation.operator;

import java.time.Instant;

/** The signed message the shop receives about one payment. */
record Notification(
        String shopRef, String shopperRef, long amountCents, String currency,
        String eventId, String paymentId, String status, Instant updatedAt) {
}
