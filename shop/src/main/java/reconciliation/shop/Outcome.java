package reconciliation.shop;

import java.util.Locale;

/** What one observation did to a top-up. The codes appear in replies and in stored discrepancies. */
enum Outcome {
    APPLIED,
    DUPLICATE,
    REGISTRATION_PENDING,
    INVALID_REFERENCE,
    UNKNOWN_REFERENCE,
    OWNER_MISMATCH,
    CURRENCY_MISMATCH,
    AMOUNT_MISMATCH,
    INVALID_STATUS,
    PAYMENT_MISMATCH,
    TERMINAL_CONFLICT;

    String code() {
        return name().toLowerCase(Locale.ROOT);
    }
}
