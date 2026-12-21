package reconciliation.acceptance;

import java.time.Instant;
import java.util.List;

/** The parts of the services' JSON that the scenarios check. */
final class Views {

    record TopUp(String id, String shopRef, long amountCents, String status, Instant createdAt) {
    }

    record Order(String id, String status) {
    }

    record Attempt(String id, String orderId, String status, String error, Instant createdAt) {
    }

    record Entry(String topUpId, String orderId, String source, String runId, long deltaCents, Instant createdAt) {
    }

    record Account(long balanceCents, List<TopUp> topUps, List<Order> orders, List<Attempt> attempts, List<Entry> entries) {
    }

    record Issue(String shopRef, String paymentId, String reason, Instant createdAt) {
    }

    record Run(String id, String status, String error, int scanned, int duplicates, Instant startedAt,
               List<Entry> recovered, List<Issue> discrepancies) {
    }

    record RunList(List<Run> runs, int totalRuns, List<Issue> notificationIssues) {
    }

    private Views() {
    }
}
