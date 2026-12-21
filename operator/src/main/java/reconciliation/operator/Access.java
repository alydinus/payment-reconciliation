package reconciliation.operator;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.security.SecureRandom;
import java.util.HexFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import reconciliation.common.ApiException;
import reconciliation.common.Signatures;

/** Keeps the shop's service credential and the demo operator's browser session independent. */
final class Access {

    private static final String COOKIE = "operator_session";

    private final String token;
    private final String password;
    private final String session;

    Access(String token, String password, String session) {
        this.token = token;
        this.password = password;
        this.session = session;
    }

    /** A restart signs everyone out, because the session is only kept in memory. */
    static String newSession() {
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        return HexFormat.of().formatHex(random);
    }

    void requireService(HttpServletRequest request) {
        if (!Signatures.matches("Bearer " + token, request.getHeader("Authorization"))) {
            throw unauthorized();
        }
    }

    void requireAdmin(HttpServletRequest request) {
        if (!Signatures.matches(session, cookie(request))) {
            throw unauthorized();
        }
        if (!request.getMethod().equals("GET")) {
            requireSameOrigin(request);
        }
    }

    void requireSameOrigin(HttpServletRequest request) {
        String origin = request.getHeader("Origin");
        boolean same = origin == null || origin.isEmpty()
                || origin.equals(request.getScheme() + "://" + request.getHeader("Host"));
        if (!same || "cross-site".equals(request.getHeader("Sec-Fetch-Site"))) {
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden");
        }
    }

    ResponseCookie signIn(HttpServletRequest request, String username, String offered) {
        if (!"admin".equals(username) || !Signatures.matches(password, offered)) {
            throw unauthorized();
        }
        return ResponseCookie.from(COOKIE, session).path("/").httpOnly(true).sameSite("Strict").secure(request.isSecure()).build();
    }

    private static String cookie(HttpServletRequest request) {
        if (request.getCookies() != null) {
            for (Cookie cookie : request.getCookies()) {
                if (cookie.getName().equals(COOKIE)) {
                    return cookie.getValue();
                }
            }
        }
        return null;
    }

    private static ApiException unauthorized() {
        return new ApiException(HttpStatus.UNAUTHORIZED, "unauthorized");
    }
}
