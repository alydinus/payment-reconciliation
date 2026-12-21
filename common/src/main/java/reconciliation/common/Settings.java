package reconciliation.common;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Reads configuration from the environment without ever repeating a value in an error. */
public final class Settings {

    private static final Pattern DURATION_PART = Pattern.compile("(\\d+(?:\\.\\d*)?|\\.\\d+)(ns|us|ms|s|m|h)");
    private static final Map<String, Long> NANOS = Map.of(
            "ns", 1L, "us", 1_000L, "ms", 1_000_000L,
            "s", 1_000_000_000L, "m", 60_000_000_000L, "h", 3_600_000_000_000L);

    private final Map<String, String> environment;

    public Settings(Map<String, String> environment) {
        this.environment = environment;
    }

    public String required(String name) {
        String value = environment.get(name);
        if (value == null || value.isEmpty()) {
            throw new IllegalStateException("missing configuration " + name);
        }
        return value;
    }

    public String requiredUrl(String name) {
        return required(name).replaceAll("/+$", "");
    }

    public String optional(String name, String fallback) {
        String value = environment.get(name);
        return value == null || value.isEmpty() ? fallback : value;
    }

    /** Accepts durations such as {@code 2s}, {@code 500ms} or {@code 1m30s}. */
    public Duration positiveDuration(String name, Duration fallback) {
        String value = optional(name, "");
        if (value.isEmpty()) {
            return fallback;
        }
        Matcher part = DURATION_PART.matcher(value);
        BigDecimal nanos = BigDecimal.ZERO;
        int end = 0;
        while (end < value.length() && part.find(end) && part.start() == end) {
            nanos = nanos.add(new BigDecimal(part.group(1)).multiply(BigDecimal.valueOf(NANOS.get(part.group(2)))));
            end = part.end();
        }
        if (end != value.length() || nanos.longValue() <= 0) {
            throw new IllegalStateException("invalid configuration " + name);
        }
        return Duration.ofNanos(nanos.longValue());
    }
}
