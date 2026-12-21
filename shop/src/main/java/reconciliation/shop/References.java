package reconciliation.shop;

import java.util.regex.Pattern;

/** Identifiers as they appear in URLs, headers and operator records. */
final class References {

    private static final Pattern UUID =
            Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    private References() {
    }

    static boolean isUuid(String value) {
        return value != null && UUID.matcher(value).matches();
    }

    /** Hides anything that is not an ID, because PostgreSQL text cannot hold every string. */
    static String orEmpty(String value) {
        return isUuid(value) ? value : "";
    }

    /** The seeded identity that the operator knows a shopper by. */
    static String shopper(String username) {
        return username.equals("shopper")
                ? "00000000-0000-4000-8000-000000000101" : "00000000-0000-4000-8000-000000000102";
    }
}
