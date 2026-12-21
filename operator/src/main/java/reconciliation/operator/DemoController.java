package reconciliation.operator;

import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Objects;
import java.util.Set;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import reconciliation.common.ApiException;
import reconciliation.common.Json;
import reconciliation.common.Replies;

/** The demo operator's controls. They decide outcomes and how the shop hears about them. */
@RestController
class DemoController {

    record Credentials(String username, String password) {
    }

    /** The reply has always spelled this field with a capital letter. */
    record Mode(@JsonProperty("Mode") String mode) {
    }

    record Decision(String status, String delivery) {
        Decision {
            status = Objects.requireNonNullElse(status, "");
            delivery = Objects.requireNonNullElse(delivery, "");
        }
    }

    private static final Set<String> DELIVERIES = Set.of("immediate", "withheld", "dropped", "replay");

    private final Payments payments;
    private final Access access;

    DemoController(Payments payments, Access access) {
        this.payments = payments;
        this.access = access;
    }

    @PostMapping("/login")
    ResponseEntity<Void> login(HttpServletRequest request) {
        access.requireSameOrigin(request);
        Credentials credentials = read(request, Credentials.class);
        return ResponseEntity.noContent().header(HttpHeaders.SET_COOKIE,
                access.signIn(request, credentials.username(), credentials.password()).toString()).build();
    }

    @GetMapping("/demo/payments")
    ResponseEntity<byte[]> list(HttpServletRequest request) {
        access.requireAdmin(request);
        return Replies.json(HttpStatus.OK, payments.overview());
    }

    @PostMapping("/demo/mode")
    ResponseEntity<byte[]> mode(HttpServletRequest request) {
        access.requireAdmin(request);
        Mode input = read(request, Mode.class);
        if (!"auto".equals(input.mode()) && !"manual".equals(input.mode())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_mode");
        }
        payments.setAutomatic(input.mode().equals("auto"));
        return Replies.json(HttpStatus.OK, input);
    }

    @PostMapping("/demo/payments/{shopRef}")
    ResponseEntity<byte[]> decide(@PathVariable String shopRef, HttpServletRequest request) {
        access.requireAdmin(request);
        Decision input = read(request, Decision.class);
        boolean replayOnly = input.status().isEmpty() && input.delivery().equals("replay");
        if (!Registration.isReference(shopRef) || !(Payment.isTerminal(input.status()) || replayOnly)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_input");
        }
        if (!DELIVERIES.contains(input.delivery())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_delivery");
        }
        return Replies.json(HttpStatus.OK, payments.decide(shopRef, input.status(), input.delivery()));
    }

    private static <T> T read(HttpServletRequest request, Class<T> type) {
        try {
            return Json.read(request, 4096, type);
        } catch (Json.InvalidJson e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_input");
        }
    }
}
