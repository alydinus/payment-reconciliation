package reconciliation.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** 004 FR-5: HMAC-SHA256 signatures for webhooks and sessions. The secrets are test-only values. */
class SignaturesTest {

    private static final String SECRET = "webhook-test-secret";
    private static final byte[] BODY = "{\"eventId\":\"e\"}".getBytes(StandardCharsets.UTF_8);

    private static byte[] bytes(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }

    @Test
    @DisplayName("001 FR-2 a signature is lower-case hex HMAC-SHA256 and verifies")
    void roundTrip() {
        String signature = Signatures.sign(SECRET, BODY);
        assertTrue(signature.matches("[0-9a-f]{64}"), signature);
        assertTrue(Signatures.verify(SECRET, signature, BODY));
        assertTrue(Signatures.verify(SECRET, signature.toUpperCase(Locale.ROOT), BODY));
        assertEquals(signature, Signatures.sign(SECRET, BODY));
    }

    @Test
    @DisplayName("001 FR-2 the signature matches the published HMAC-SHA256 test vector")
    void knownVector() {
        // RFC 4231 test case 2.
        assertEquals("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
                Signatures.sign("Jefe", bytes("what do ya want for nothing?")));
    }

    @Test
    @DisplayName("001 FR-2 parts are signed as one concatenated message")
    void parts() {
        assertEquals(Signatures.sign(SECRET, bytes("12.body")), Signatures.sign(SECRET, bytes("12."), bytes("body")));
        assertEquals(Signatures.sign(SECRET), Signatures.sign(SECRET, new byte[0]));
    }

    @Test
    @DisplayName("001 FR-2 a signature made with another key is rejected")
    void wrongKey() {
        assertFalse(Signatures.verify(SECRET, Signatures.sign("another-secret", BODY), BODY));
        assertNotEquals(Signatures.sign(SECRET, BODY), Signatures.sign("another-secret", BODY));
    }

    @Test
    @DisplayName("001 FR-2 a signature over another body is rejected")
    void wrongBody() {
        assertFalse(Signatures.verify(SECRET, Signatures.sign(SECRET, BODY), bytes("{\"eventId\":\"f\"}")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "zz", "abc", "not a signature", "0x00",
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec38",
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec384300"})
    @DisplayName("001 FR-2 a malformed signature is rejected without an error")
    void malformed(String signature) {
        assertFalse(Signatures.verify(SECRET, signature, BODY));
    }

    @Test
    @DisplayName("001 FR-2 a truncated valid signature is rejected")
    void truncated() {
        String signature = Signatures.sign(SECRET, BODY);
        assertFalse(Signatures.verify(SECRET, signature.substring(0, 62), BODY));
        assertFalse(Signatures.verify(SECRET, signature + "00", BODY));
    }

    @Test
    @DisplayName("001 FR-2 the webhook signature covers the timestamp, a dot and the raw body")
    void webhookForm() {
        byte[][] parts = Signatures.webhook("1767225600", BODY);
        assertEquals(2, parts.length);
        assertEquals("1767225600.", new String(parts[0], StandardCharsets.UTF_8));
        assertEquals(BODY, parts[1]);
        String signature = Signatures.sign(SECRET, parts);
        assertEquals(Signatures.sign(SECRET, bytes("1767225600.{\"eventId\":\"e\"}")), signature);
        assertTrue(Signatures.verify(SECRET, signature, Signatures.webhook("1767225600", BODY)));
        assertFalse(Signatures.verify(SECRET, signature, Signatures.webhook("1767225601", BODY)));
        assertFalse(Signatures.verify(SECRET, signature, BODY));
    }

    @Test
    @DisplayName("001 NFR-4 passwords are compared exactly")
    void matches() {
        assertTrue(Signatures.matches("shopper-test", "shopper-test"));
        assertTrue(Signatures.matches("", ""));
        assertFalse(Signatures.matches("shopper-test", "shopper-tesT"));
        assertFalse(Signatures.matches("shopper-test", "shopper-test "));
        assertFalse(Signatures.matches("shopper-test", "shopper"));
        assertFalse(Signatures.matches("shopper-test", ""));
        assertFalse(Signatures.matches("shopper-test", null));
        assertTrue(Signatures.matches("p\u00e4ssw\u00f6rd", "p\u00e4ssw\u00f6rd"));
    }
}
