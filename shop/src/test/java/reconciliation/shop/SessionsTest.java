package reconciliation.shop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.mock.web.MockHttpServletRequest;
import reconciliation.common.ApiException;
import reconciliation.common.Signatures;

/** 004 FR-5: session cookies without a database. The secret and passwords are test-only values. */
class SessionsTest {

    private static final String SECRET = "session-test-secret";
    private static final String COOKIE = "shop_session";

    private final Sessions sessions = new Sessions(SECRET, Map.of(
            "shopper", "shopper-test", "other", "other-test", Sessions.ADMIN, "admin-test"));

    private static void assertRejected(HttpStatus status, String code, Runnable action) {
        ApiException error = assertThrows(ApiException.class, action::run);
        assertEquals(status, error.status());
        assertEquals(code, error.getMessage());
    }

    private static MockHttpServletRequest withCookie(String value) {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setCookies(new Cookie(COOKIE, value));
        return request;
    }

    /** A correctly signed cookie value, as the shop would issue it, for any user and expiry. */
    private static String signed(String username, String expiry) {
        String value = username + "." + expiry;
        return value + "." + Signatures.sign(SECRET, ("shop-session:" + value).getBytes(StandardCharsets.UTF_8));
    }

    private static String future() {
        return Long.toString(Instant.now().plus(Duration.ofHours(1)).getEpochSecond());
    }

    private String signIn(String username, String password) {
        return sessions.signIn(new MockHttpServletRequest(), username, password).getValue();
    }

    @Test
    @DisplayName("001 NFR-4 a wrong password is rejected as invalid credentials")
    void wrongPassword() {
        assertRejected(HttpStatus.UNAUTHORIZED, "invalid_credentials",
                () -> sessions.signIn(new MockHttpServletRequest(), "shopper", "other-test"));
        assertRejected(HttpStatus.UNAUTHORIZED, "invalid_credentials",
                () -> sessions.signIn(new MockHttpServletRequest(), "shopper", null));
        assertRejected(HttpStatus.UNAUTHORIZED, "invalid_credentials",
                () -> sessions.signIn(new MockHttpServletRequest(), "shopper", "shopper-test "));
    }

    @Test
    @DisplayName("001 NFR-4 an unknown or missing user is rejected as invalid credentials")
    void unknownUser() {
        assertRejected(HttpStatus.UNAUTHORIZED, "invalid_credentials",
                () -> sessions.signIn(new MockHttpServletRequest(), "ghost", "shopper-test"));
        assertRejected(HttpStatus.UNAUTHORIZED, "invalid_credentials",
                () -> sessions.signIn(new MockHttpServletRequest(), null, "shopper-test"));
        assertRejected(HttpStatus.UNAUTHORIZED, "invalid_credentials",
                () -> sessions.signIn(new MockHttpServletRequest(), "Shopper", "shopper-test"));
    }

    @Test
    @DisplayName("001 NFR-4 a signed-in cookie identifies its shopper")
    void roundTrip() {
        assertEquals("shopper", sessions.requireShopper(withCookie(signIn("shopper", "shopper-test"))));
        assertEquals("other", sessions.requireShopper(withCookie(signIn("other", "other-test"))));
        sessions.requireAdmin(withCookie(signIn(Sessions.ADMIN, "admin-test")));
    }

    @Test
    @DisplayName("001 NFR-4 the session cookie is found among other cookies")
    void amongOtherCookies() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setCookies(new Cookie("theme", "dark"), new Cookie(COOKIE, signIn("shopper", "shopper-test")));
        assertEquals("shopper", sessions.requireShopper(request));
    }

    @Test
    @DisplayName("001 NFR-4 a tampered session cookie is not accepted")
    void tampered() {
        String value = signIn("shopper", "shopper-test");
        String[] parts = value.split("\\.");
        char last = parts[2].charAt(parts[2].length() - 1);
        String flipped = parts[2].substring(0, parts[2].length() - 1) + (last == '0' ? '1' : '0');
        for (String forged : new String[] {
                parts[0] + "." + parts[1] + "." + flipped,
                "other." + parts[1] + "." + parts[2],
                "admin." + parts[1] + "." + parts[2],
                parts[0] + "." + (Long.parseLong(parts[1]) + 1) + "." + parts[2],
                parts[0] + "." + parts[1] + ".not-hex",
                parts[0] + "." + parts[1] + "."}) {
            assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated", () -> sessions.requireShopper(withCookie(forged)));
        }
        Sessions otherSecret = new Sessions("another-secret", Map.of("shopper", "shopper-test"));
        assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated", () -> otherSecret.requireShopper(withCookie(value)));
    }

    @Test
    @DisplayName("001 NFR-4 an expired session cookie is not accepted")
    void expired() {
        long now = Instant.now().getEpochSecond();
        for (long expiry : new long[] {now - 1, now - 3600, 0}) {
            assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated",
                    () -> sessions.requireShopper(withCookie(signed("shopper", Long.toString(expiry)))));
        }
        assertEquals("shopper", sessions.requireShopper(withCookie(signed("shopper", future()))));
    }

    @ParameterizedTest
    @ValueSource(strings = {"soon", "", "1e10", "99999999999999999999", " 1"})
    @DisplayName("001 NFR-4 a correctly signed cookie with a non-numeric expiry is not accepted")
    void nonNumericExpiry(String expiry) {
        assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated",
                () -> sessions.requireShopper(withCookie(signed("shopper", expiry))));
    }

    @Test
    @DisplayName("001 NFR-4 a cookie with the wrong number of parts is not accepted")
    void wrongPartCount() {
        String value = signIn("shopper", "shopper-test");
        String signature = value.substring(value.lastIndexOf('.') + 1);
        for (String malformed : new String[] {"", "shopper", "shopper." + future(), value + ".extra",
                "shopper." + future() + ".x." + signature, "..", "..."}) {
            assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated", () -> sessions.requireShopper(withCookie(malformed)));
        }
    }

    @Test
    @DisplayName("001 NFR-4 a correctly signed cookie for an unknown user is not accepted")
    void unknownSigned() {
        assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated",
                () -> sessions.requireShopper(withCookie(signed("ghost", future()))));
    }

    @Test
    @DisplayName("001 NFR-4 a request without the session cookie is unauthenticated")
    void noCookie() {
        assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated", () -> sessions.requireShopper(new MockHttpServletRequest()));
        assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated", () -> sessions.requireAdmin(new MockHttpServletRequest()));
        MockHttpServletRequest unrelated = new MockHttpServletRequest();
        unrelated.setCookies(new Cookie("operator_session", signIn("shopper", "shopper-test")));
        assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated", () -> sessions.requireShopper(unrelated));
    }

    @Test
    @DisplayName("001 NFR-4 a page showing another user cannot act for the signed-in one")
    void identityMismatch() {
        String value = signIn("shopper", "shopper-test");
        MockHttpServletRequest stale = withCookie(value);
        stale.addHeader("X-Shop-User", "other");
        assertRejected(HttpStatus.FORBIDDEN, "identity_mismatch", () -> sessions.requireShopper(stale));

        MockHttpServletRequest several = withCookie(value);
        several.addHeader("X-Shop-User", "shopper");
        several.addHeader("X-Shop-User", "other");
        assertRejected(HttpStatus.FORBIDDEN, "identity_mismatch", () -> sessions.requireShopper(several));

        MockHttpServletRequest empty = withCookie(value);
        empty.addHeader("X-Shop-User", "");
        assertRejected(HttpStatus.FORBIDDEN, "identity_mismatch", () -> sessions.requireShopper(empty));

        MockHttpServletRequest admin = withCookie(signIn(Sessions.ADMIN, "admin-test"));
        admin.addHeader("X-Shop-User", "shopper");
        assertRejected(HttpStatus.FORBIDDEN, "identity_mismatch", () -> sessions.requireAdmin(admin));

        MockHttpServletRequest matching = withCookie(value);
        matching.addHeader("X-Shop-User", "shopper");
        matching.addHeader("X-Shop-User", "shopper");
        assertEquals("shopper", sessions.requireShopper(matching));
    }

    @Test
    @DisplayName("001 NFR-4 a shopper is not an admin and an admin is not a shopper")
    void roles() {
        assertRejected(HttpStatus.FORBIDDEN, "forbidden",
                () -> sessions.requireAdmin(withCookie(signIn("shopper", "shopper-test"))));
        assertRejected(HttpStatus.FORBIDDEN, "forbidden",
                () -> sessions.requireShopper(withCookie(signIn(Sessions.ADMIN, "admin-test"))));
    }

    @Test
    @DisplayName("001 NFR-4 the session cookie is HTTP-only, strict, site-wide and lasts 12 hours")
    void signInCookie() {
        long before = Instant.now().getEpochSecond();
        ResponseCookie cookie = sessions.signIn(new MockHttpServletRequest(), "shopper", "shopper-test");
        long after = Instant.now().getEpochSecond();
        assertEquals(COOKIE, cookie.getName());
        assertTrue(cookie.isHttpOnly());
        assertEquals("Strict", cookie.getSameSite());
        assertEquals("/", cookie.getPath());
        assertFalse(cookie.isSecure());
        assertEquals(Duration.ofHours(12), cookie.getMaxAge());
        String[] parts = cookie.getValue().split("\\.");
        assertEquals(3, parts.length);
        assertEquals("shopper", parts[0]);
        long expiry = Long.parseLong(parts[1]);
        assertTrue(expiry >= before + 12 * 3600 && expiry <= after + 12 * 3600, cookie.getValue());
        assertTrue(parts[2].matches("[0-9a-f]{64}"), parts[2]);
        String header = cookie.toString();
        assertTrue(header.contains("HttpOnly") && header.contains("SameSite=Strict"), header);
    }

    @Test
    @DisplayName("001 NFR-4 the session cookie is secure when the request is")
    void secureFollowsRequest() {
        MockHttpServletRequest secure = new MockHttpServletRequest();
        secure.setSecure(true);
        assertTrue(sessions.signIn(secure, "shopper", "shopper-test").isSecure());
        assertTrue(sessions.signOut(secure).isSecure());
        assertFalse(sessions.signOut(new MockHttpServletRequest()).isSecure());
    }

    @Test
    @DisplayName("001 NFR-4 sign-out clears the session cookie with the same attributes")
    void signOut() {
        ResponseCookie cookie = sessions.signOut(new MockHttpServletRequest());
        assertEquals(COOKIE, cookie.getName());
        assertEquals("", cookie.getValue());
        assertEquals(Duration.ZERO, cookie.getMaxAge());
        assertTrue(cookie.isHttpOnly());
        assertEquals("Strict", cookie.getSameSite());
        assertEquals("/", cookie.getPath());
        assertRejected(HttpStatus.UNAUTHORIZED, "unauthenticated", () -> sessions.requireShopper(withCookie(cookie.getValue())));
    }

    @Test
    @DisplayName("001 FR-2 a session signature is never valid as a webhook signature")
    void notAWebhookSignature() {
        String value = signIn("shopper", "shopper-test");
        int dot = value.lastIndexOf('.');
        String covered = value.substring(0, dot);
        String signature = value.substring(dot + 1);
        // The webhook form signs "timestamp.body"; split the same bytes that way and both ways must fail.
        int first = covered.indexOf('.');
        byte[][] asWebhook = Signatures.webhook(covered.substring(0, first),
                covered.substring(first + 1).getBytes(StandardCharsets.UTF_8));
        assertFalse(Signatures.verify(SECRET, signature, asWebhook));
        assertFalse(Signatures.verify(SECRET, signature, covered.getBytes(StandardCharsets.UTF_8)));
        assertTrue(Signatures.verify(SECRET, signature, ("shop-session:" + covered).getBytes(StandardCharsets.UTF_8)));
    }
}
