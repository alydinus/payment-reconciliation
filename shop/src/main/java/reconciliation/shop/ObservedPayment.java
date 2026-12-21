package reconciliation.shop;

import java.time.Instant;
import java.util.Objects;

/** What the operator says about a payment, whether it arrives by notification or by scan. */
record ObservedPayment(
        String shopRef, String shopperRef, String paymentId, long amountCents, String currency,
        String status, Instant updatedAt, long sequence, Instant createdAt, String delivery) {

    ObservedPayment {
        shopRef = Objects.requireNonNullElse(shopRef, "");
        shopperRef = Objects.requireNonNullElse(shopperRef, "");
        paymentId = Objects.requireNonNullElse(paymentId, "");
        currency = Objects.requireNonNullElse(currency, "");
        status = Objects.requireNonNullElse(status, "");
    }
}
