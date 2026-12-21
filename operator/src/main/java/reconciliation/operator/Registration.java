package reconciliation.operator;

import java.util.Objects;
import java.util.regex.Pattern;

/** What the shop asks the operator to collect. It never changes once accepted. */
record Registration(String shopRef, String shopperRef, long amountCents, String currency) {

    private static final Pattern LOWERCASE_UUID =
            Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");

    Registration {
        shopRef = Objects.requireNonNullElse(shopRef, "");
        shopperRef = Objects.requireNonNullElse(shopperRef, "");
        currency = Objects.requireNonNullElse(currency, "");
    }

    /** The reference in the path is authoritative. A body may leave it out but not contradict it. */
    Registration withPathReference(String pathRef) {
        return shopRef.isEmpty() ? new Registration(pathRef, shopperRef, amountCents, currency) : this;
    }

    boolean isValidFor(String pathRef) {
        return shopRef.equals(pathRef) && isReference(shopRef) && isReference(shopperRef)
                && amountCents >= 1 && amountCents <= 1_000_000 && currency.equals("USD");
    }

    static boolean isReference(String value) {
        return LOWERCASE_UUID.matcher(value).matches();
    }
}
