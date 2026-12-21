package reconciliation.shop;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Locale;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import reconciliation.common.ApiException;
import reconciliation.common.Json;
import reconciliation.common.Replies;

/** The shopper's API. Identity always comes from the session, never from the request. */
@RestController
class WalletController {

    record TopUpRequest(long amountCents) {
    }

    private static final long MAX_TOP_UP_CENTS = 1_000_000;

    private final Sessions sessions;
    private final Wallets wallets;
    private final Registrations registrations;
    private final Pools pools;

    WalletController(Sessions sessions, Wallets wallets, Registrations registrations, Pools pools) {
        this.sessions = sessions;
        this.wallets = wallets;
        this.registrations = registrations;
        this.pools = pools;
    }

    @GetMapping("/api/account")
    ResponseEntity<byte[]> account(HttpServletRequest request) {
        return Replies.document(wallets.account(sessions.requireShopper(request)));
    }

    @PostMapping("/api/top-ups")
    ResponseEntity<byte[]> topUp(HttpServletRequest request) {
        String username = sessions.requireShopper(request);
        String key = intentKey(request);
        long amount;
        try {
            amount = Json.read(request, 4096, TopUpRequest.class).amountCents();
        } catch (Json.InvalidJson e) {
            throw invalidInput();
        }
        if (amount < 1 || amount > MAX_TOP_UP_CENTS) {
            throw invalidInput();
        }
        Wallets.StartedTopUp started = wallets.startTopUp(username, key, amount);
        Wallets.TopUp topUp = started.topUp();
        if (topUp.amountCents() != amount) {
            throw new ApiException(HttpStatus.CONFLICT, "key_conflict");
        }
        HttpStatus status = started.created() ? HttpStatus.CREATED : HttpStatus.OK;
        if (!started.registered() && !registrations.register(pools.main(), topUp.id(), username, amount)) {
            status = HttpStatus.ACCEPTED;
        }
        return Replies.json(status, topUp);
    }

    @PostMapping("/api/orders/{id}/pay")
    ResponseEntity<byte[]> pay(@PathVariable String id, HttpServletRequest request) {
        String username = sessions.requireShopper(request);
        String key = intentKey(request);
        String orderId = id.toLowerCase(Locale.ROOT);
        if (!References.isUuid(orderId)) {
            throw invalidInput();
        }
        try {
            Json.requireEmpty(request);
        } catch (Json.InvalidJson e) {
            throw invalidInput();
        }
        Wallets.Attempt attempt = wallets.pay(username, key, orderId);
        return Replies.json(attempt.error() == null ? HttpStatus.OK : HttpStatus.CONFLICT, attempt);
    }

    private static String intentKey(HttpServletRequest request) {
        String key = request.getHeader("Idempotency-Key");
        if (!References.isUuid(key)) {
            throw invalidInput();
        }
        return key;
    }

    private static ApiException invalidInput() {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_input");
    }
}
