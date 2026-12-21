package reconciliation.operator;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;

/** The operator's own record of one payment, as every listing shows it. */
record Payment(
        String shopRef, String shopperRef, long amountCents, String currency, String paymentId,
        String status, Instant updatedAt, long sequence,
        @JsonInclude(JsonInclude.Include.NON_EMPTY) String delivery) {

    boolean isTerminal() {
        return isTerminal(status);
    }

    static boolean isTerminal(String status) {
        return "confirmed".equals(status) || "failed".equals(status);
    }

    boolean matches(Registration registration) {
        return registration.equals(new Registration(shopRef, shopperRef, amountCents, currency));
    }
}
