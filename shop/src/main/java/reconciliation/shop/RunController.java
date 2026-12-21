package reconciliation.shop;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;
import reconciliation.common.ApiException;
import reconciliation.common.Json;
import reconciliation.common.Replies;

/** Reconciliation controls, for the operator only. */
@RestController
class RunController {

    private final Sessions sessions;
    private final Reconciler reconciler;
    private final RunHistory history;

    RunController(Sessions sessions, Reconciler reconciler, RunHistory history) {
        this.sessions = sessions;
        this.reconciler = reconciler;
        this.history = history;
    }

    @PostMapping("/api/reconciliations")
    ResponseEntity<byte[]> start(HttpServletRequest request) {
        sessions.requireAdmin(request);
        try {
            Json.requireEmpty(request);
        } catch (Json.InvalidJson e) {
            throw invalidInput();
        }
        Reconciler.Start start = reconciler.begin(Duration.ofSeconds(3));
        if (start.started()) {
            return Replies.json(HttpStatus.ACCEPTED, Map.of("id", start.runId(), "status", "running"));
        }
        // The run that holds the lock may not have published its ID yet.
        return Replies.json(HttpStatus.CONFLICT, start.runId() == null
                ? Map.of("error", "run_busy") : Map.of("error", "run_busy", "id", start.runId()));
    }

    @GetMapping("/api/reconciliations")
    ResponseEntity<byte[]> list(HttpServletRequest request) {
        sessions.requireAdmin(request);
        return Replies.document(history.list());
    }

    @GetMapping("/api/reconciliations/{id}")
    ResponseEntity<byte[]> find(@PathVariable String id, HttpServletRequest request) {
        sessions.requireAdmin(request);
        if (!References.isUuid(id)) {
            throw invalidInput();
        }
        return Replies.document(history.find(id)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "run_not_found")));
    }

    private static ApiException invalidInput() {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_input");
    }
}
