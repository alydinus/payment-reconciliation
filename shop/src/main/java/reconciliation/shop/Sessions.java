package reconciliation.shop;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Collections;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import reconciliation.common.ApiException;
import reconciliation.common.Signatures;

/**
 * Stateless sessions in a signed cookie of the form {@code username.expiry.signature}. The same
 * cookie stays valid across restarts.
 */
final class Sessions {

    static final String ADMIN = "admin";
    private static final String COOKIE = "shop_session";
    private static final Duration LIFETIME = Duration.ofHours(12);

    private final String secret;
    private final Map<String, String> passwords;

    Sessions(String secret, Map<String, String> passwords) {
        this.secret = secret;
        this.passwords = passwords;
    }

    ResponseCookie signIn(HttpServletRequest request, String username, String password) {
        String expected = username == null ? null : passwords.get(username);
        if (expected == null || !Signatures.matches(expected, password)) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "invalid_credentials");
        }
        String value = username + "." + Instant.now().plus(LIFETIME).getEpochSecond();
        return cookie(request, value + "." + Signatures.sign(secret, signedBytes(value)), LIFETIME);
    }

    ResponseCookie signOut(HttpServletRequest request) {
        return cookie(request, "", Duration.ZERO);
    }

    String requireShopper(HttpServletRequest request) {
        return require(request, false);
    }

    void requireAdmin(HttpServletRequest request) {
        require(request, true);
    }

    private String require(HttpServletRequest request, boolean admin) {
        String username = username(request);
        if (username == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "unauthenticated");
        }
        // The page says whom it shows, so a stale tab cannot act for a newer sign-in.
        for (String displayed : Collections.list(request.getHeaders("X-Shop-User"))) {
            if (!displayed.equals(username)) {
                throw new ApiException(HttpStatus.FORBIDDEN, "identity_mismatch");
            }
        }
        if (username.equals(ADMIN) != admin) {
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden");
        }
        return username;
    }

    private String username(HttpServletRequest request) {
        String value = null;
        if (request.getCookies() != null) {
            for (Cookie cookie : request.getCookies()) {
                if (cookie.getName().equals(COOKIE)) {
                    value = cookie.getValue();
                    break;
                }
            }
        }
        String[] parts = value == null ? new String[0] : value.split("\\.", -1);
        if (parts.length != 3 || !passwords.containsKey(parts[0])
                || !Signatures.verify(secret, parts[2], signedBytes(parts[0] + "." + parts[1]))) {
            return null;
        }
        try {
            return Long.parseLong(parts[1]) > Instant.now().getEpochSecond() ? parts[0] : null;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** The prefix keeps a session signature from ever being valid as a webhook signature. */
    private static byte[] signedBytes(String value) {
        return ("shop-session:" + value).getBytes(StandardCharsets.UTF_8);
    }

    private static ResponseCookie cookie(HttpServletRequest request, String value, Duration maxAge) {
        return ResponseCookie.from(COOKIE, value).path("/").httpOnly(true).sameSite("Strict")
                .secure(request.isSecure()).maxAge(maxAge).build();
    }
}
