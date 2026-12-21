package reconciliation.operator;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RestController;
import reconciliation.common.ApiException;
import reconciliation.common.Json;
import reconciliation.common.Replies;

/** The interface the shop uses, authenticated with the service credential. */
@RestController
class PaymentController {

    private static final int DEFAULT_LIMIT = 50;
    private static final int MAX_LIMIT = 500;

    private final Payments payments;
    private final Access access;

    PaymentController(Payments payments, Access access) {
        this.payments = payments;
        this.access = access;
    }

    @PutMapping("/payments/{shopRef}")
    ResponseEntity<byte[]> register(@PathVariable String shopRef, HttpServletRequest request) {
        access.requireService(request);
        Registration input;
        try {
            input = Json.read(request, 4096, Registration.class).withPathReference(shopRef);
        } catch (Json.InvalidJson e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_input");
        }
        if (!input.isValidFor(shopRef)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_input");
        }
        Payments.Registered result = payments.register(input);
        return Replies.json(result.created() ? HttpStatus.CREATED : HttpStatus.OK, result.payment());
    }

    @GetMapping("/payments")
    ResponseEntity<byte[]> list(HttpServletRequest request) {
        access.requireService(request);
        Long after = number(request, "after");
        Long upper = number(request, "upper");
        Long limit = number(request, "limit");
        long start = after == null ? 0 : after;
        long size = limit == null ? DEFAULT_LIMIT : limit;
        if (start < 0 || (upper != null && start > upper) || size < 1 || size > MAX_LIMIT) {
            throw invalidCursor();
        }
        return Replies.json(HttpStatus.OK, payments.list(start, upper, (int) size));
    }

    @GetMapping("/healthz")
    ResponseEntity<byte[]> health() {
        return payments.isAvailable() ? ResponseEntity.ok().build() : Replies.storageUnavailable();
    }

    private static Long number(HttpServletRequest request, String name) {
        String value = request.getParameter(name);
        try {
            return value == null ? null : Long.valueOf(value);
        } catch (NumberFormatException e) {
            throw invalidCursor();
        }
    }

    private static ApiException invalidCursor() {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_cursor");
    }
}
