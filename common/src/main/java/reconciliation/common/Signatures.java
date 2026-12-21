package reconciliation.common;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** HMAC-SHA256 for webhooks and session cookies, compared in constant time. */
public final class Signatures {

    private Signatures() {
    }

    public static String sign(String secret, byte[]... parts) {
        return HexFormat.of().formatHex(digest(secret, parts));
    }

    public static boolean verify(String secret, String signature, byte[]... parts) {
        byte[] provided;
        try {
            provided = HexFormat.of().parseHex(signature);
        } catch (IllegalArgumentException e) {
            return false;
        }
        return MessageDigest.isEqual(provided, digest(secret, parts));
    }

    /** The bytes a webhook signature covers: the timestamp, a dot and the raw body. */
    public static byte[][] webhook(String timestamp, byte[] body) {
        return new byte[][] {(timestamp + ".").getBytes(StandardCharsets.UTF_8), body};
    }

    public static boolean matches(String expected, String provided) {
        return provided != null && MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8), provided.getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] digest(String secret, byte[][] parts) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            for (byte[] part : parts) {
                mac.update(part);
            }
            return mac.doFinal();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256 is unavailable", e);
        }
    }
}
