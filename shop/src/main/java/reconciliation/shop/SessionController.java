package reconciliation.shop;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import reconciliation.common.ApiException;
import reconciliation.common.Json;

@RestController
class SessionController {

    record Credentials(String username, String password) {
    }

    private final Sessions sessions;

    SessionController(Sessions sessions) {
        this.sessions = sessions;
    }

    @PostMapping("/login")
    ResponseEntity<byte[]> login(HttpServletRequest request) {
        Credentials credentials;
        try {
            credentials = Json.read(request, 4096, Credentials.class);
        } catch (Json.InvalidJson e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_input");
        }
        ResponseCookie cookie = sessions.signIn(request, credentials.username(), credentials.password());
        return ResponseEntity.ok().header(HttpHeaders.SET_COOKIE, cookie.toString()).contentType(MediaType.APPLICATION_JSON)
                .body(Json.write(Map.of("username", credentials.username())));
    }

    @PostMapping("/logout")
    ResponseEntity<Void> logout(HttpServletRequest request) {
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE, sessions.signOut(request).toString()).build();
    }
}
