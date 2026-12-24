package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static reconciliation.acceptance.Fixture.FIRST_ORDER;
import static reconciliation.acceptance.Fixture.SECOND_ORDER;
import static reconciliation.acceptance.Fixture.event;
import static reconciliation.acceptance.Fixture.uuid;
import static reconciliation.acceptance.Fixture.with;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.dao.DataAccessException;
import reconciliation.acceptance.Views.Attempt;
import reconciliation.acceptance.Views.Issue;
import reconciliation.acceptance.Views.Run;
import reconciliation.acceptance.Views.RunList;
import reconciliation.acceptance.Views.TopUp;
import tools.jackson.databind.node.ObjectNode;

/** Rules outside the main acceptance flows. */
@EnabledIfEnvironmentVariable(named = TestDatabase.VARIABLE, matches = ".+")
class RulesIT {

    @Test
    @DisplayName("FR-1 FR-5 payment intents")
    void paymentIntents() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            f.topUp(1);
            f.topUp(1_000_000);

            String rejected = uuid();
            f.pay(f.shopper, FIRST_ORDER, rejected).expectError(409, "insufficient_funds");
            f.credit(20000);
            f.pay(f.shopper, FIRST_ORDER, rejected).expectError(409, "insufficient_funds");
            f.requireBalance(20000);

            String payKey = uuid();
            Client.Reply[] replies = new Client.Reply[10];
            Wait.concurrently(replies.length, i -> replies[i] = f.pay(f.shopper, FIRST_ORDER, payKey));
            assertEquals(1, Arrays.stream(replies).map(reply -> reply.expect(200).as(Attempt.class).id()).distinct().count(),
                    "one intent produced several attempts");
            f.requireBalance(12000);

            f.pay(f.shopper, SECOND_ORDER, payKey).expectError(409, "key_conflict");
            f.requireBalance(12000);
            assertEquals(1, f.shopDatabase.count("SELECT count(*) FROM orders WHERE id=?::uuid AND status='unpaid'", SECOND_ORDER));

            String startKey = uuid();
            Wait.concurrently(replies.length, i -> replies[i] = f.startTopUp("{\"amountCents\":500}", Fixture.key(startKey)));
            for (Client.Reply reply : replies) {
                assertTrue(reply.status() >= 200 && reply.status() < 300, "concurrent start failed: " + reply.status() + " " + reply.text());
            }
            assertEquals(1, Arrays.stream(replies).map(reply -> reply.as(TopUp.class).id()).distinct().count());
            assertEquals(1, f.shopDatabase.count("SELECT count(*) FROM top_ups WHERE intent_key=?::uuid", startKey));
        }
    }

    @Test
    @DisplayName("NFR-1 credits race debit")
    void creditsRaceDebit() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            f.credit(8000);
            List<Map<String, Object>> events = new ArrayList<>();
            for (int i = 0; i < 20; i++) {
                events.add(event(f.missed(100)));
            }
            Client.Reply[] replies = new Client.Reply[events.size() + 1];
            Wait.concurrently(replies.length, i -> replies[i] = i == events.size()
                    ? f.pay(f.shopper, FIRST_ORDER, uuid()) : f.notify(f.shopper, events.get(i)));
            replies[events.size()].expect(200);
            for (int i = 0; i < events.size(); i++) {
                replies[i].expect(204);
            }
            f.requireBalance(2000);
        }
    }

    @Test
    @DisplayName("NFR-1 append-only ledger")
    void appendOnlyLedger() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            f.credit(100);
            for (String statement : List.of("UPDATE entries SET delta_cents=200", "DELETE FROM entries", "TRUNCATE entries")) {
                DataAccessException error = assertThrows(DataAccessException.class,
                        () -> f.shopDatabase.sql().sql(statement).update(), statement);
                assertTrue(error.getMessage().contains("append-only"), error.getMessage());
            }
            f.requireBalance(100);
        }
    }

    @Test
    @DisplayName("NFR-4 sessions and origins")
    void sessionsAndOrigins() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            Instant later = Instant.now().plusSeconds(3600);
            visit(f, later, ServiceProcess.SECRET).expect(200);
            visit(f, later, "untrusted-test-key").expect(401);
            visit(f, Instant.now().minusSeconds(1), ServiceProcess.SECRET).expect(401);
            new Client().get(f.shopUrl + "/api/account").expect(401);

            Client leaving = f.login("shopper");
            leaving.get(f.shopUrl + "/api/account").expect(200);
            leaving.post(f.shopUrl + "/logout", null).expect(204);
            leaving.get(f.shopUrl + "/api/account").expect(401);

            start(f, "https://other.example").expect(403);
            assertTrue(f.account(f.shopper).topUps().isEmpty(), "a cross-origin request started a payment");
            start(f, f.shopUrl).expect(201);

            Map<String, Object> payment = f.missed(100);
            f.notify(f.shopper, event(payment), Instant.now().plusSeconds(360), ServiceProcess.SECRET).expect(401);
            f.requireBalance(0);
        }
    }

    private static Client.Reply visit(Fixture f, Instant expiry, String secret) {
        String value = "shopper." + expiry.getEpochSecond();
        return new Client().send("GET", f.shopUrl + "/api/account", null, Map.of(
                "Cookie", "shop_session=" + value + "." + Fixture.hmac(secret, "shop-session:" + value)));
    }

    private static Client.Reply start(Fixture f, String origin) {
        return f.startTopUp("{\"amountCents\":500}", Map.of("Idempotency-Key", uuid(), "Origin", origin));
    }

    @Test
    @DisplayName("FR-2 deferred and contradictory webhooks")
    void webhookOutcomes() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            // The operator accepts the payment, but its reply never reaches the shop.
            f.proxy.intercept((call, next) -> {
                FaultProxy.Reply reply = next.forward(call);
                return call.method().equals("PUT") ? FaultProxy.Reply.status(503) : reply;
            });
            TopUp row = f.topUp(700, uuid(), 202);
            f.decide(row.id(), "confirmed", "withheld");
            Map<String, Object> payment = f.payment(row.id());
            f.notify(f.shopper, event(payment)).expect(503);
            f.requireBalance(0);
            f.proxy.restore();
            Wait.until(Duration.ofSeconds(15), "the registration to retry",
                    () -> f.shopDatabase.count("SELECT count(*) FROM top_ups WHERE operator_id IS NOT NULL") == 1);
            f.notify(f.shopper, event(payment)).expect(204);
            f.requireBalance(700);

            f.notify(f.shopper, event(with(payment, "status", "failed"))).expectError(409, "terminal_conflict");
            assertEquals(1, f.shopDatabase.count("""
                    SELECT count(*) FROM discrepancies WHERE run_id IS NULL AND shop_ref=?
                    AND payment_id=? AND reason='terminal_conflict'""", row.id(), payment.get("paymentId")));
            List<Issue> issues = f.runs().notificationIssues();
            assertEquals(1, issues.size(), "the operator cannot see the contradictory notification");
            assertEquals(row.id(), issues.getFirst().shopRef());
            assertEquals(payment.get("paymentId"), issues.getFirst().paymentId());
            assertEquals("terminal_conflict", issues.getFirst().reason());
            assertNotNull(issues.getFirst().createdAt());
            f.requireBalance(700);
        }
    }

    @Test
    @DisplayName("FR-3 FR-4 AC-16 a scan reports an unfinished registration only once it is overdue")
    void registrationInProgress() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            // The operator accepts the payment, but its reply never reaches the shop.
            f.proxy.intercept((call, next) -> {
                FaultProxy.Reply reply = next.forward(call);
                return call.method().equals("PUT") ? FaultProxy.Reply.status(503) : reply;
            });
            TopUp row = f.topUp(700, uuid(), 202);
            f.decide(row.id(), "confirmed", "withheld");
            // Move the start time far from the 10-second limit, so that a slow machine cannot cross it.
            f.shopDatabase.sql().sql("UPDATE top_ups SET created_at=now()+interval '1 minute'").update();
            Run young = f.run();
            assertEquals("completed", young.status());
            assertEquals(List.of(), young.discrepancies());

            f.shopDatabase.sql().sql("UPDATE top_ups SET created_at=now()-interval '1 minute'").update();
            Run overdue = f.run();
            assertEquals("completed_with_issues", overdue.status());
            assertEquals(1, overdue.discrepancies().size());
            assertEquals("registration_pending", overdue.discrepancies().getFirst().reason());
            assertEquals(row.id(), overdue.discrepancies().getFirst().shopRef());
            f.requireBalance(0);

            f.proxy.restore();
            f.shopDatabase.sql().sql("UPDATE top_ups SET next_attempt_at=now()").update();
            Wait.until(Duration.ofSeconds(15), "the registration to retry",
                    () -> f.shopDatabase.count("SELECT count(*) FROM top_ups WHERE operator_id IS NOT NULL") == 1);
            assertEquals(1, f.run().recovered().size());
            f.requireBalance(700);
        }
    }

    @Test
    @DisplayName("FR-4 run reporting")
    void runReporting() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            f.credit(100);
            Run clean = f.run();
            assertEquals("completed", clean.status());
            assertEquals(1, clean.scanned());
            assertEquals(1, clean.duplicates());

            f.proxy.editPages(page -> ((ObjectNode) page.get("payments").get(0)).put("amountCents", 101));
            Run run = f.run();
            assertEquals("completed_with_issues", run.status());
            assertEquals(List.of("amount_mismatch"), run.discrepancies().stream().map(Issue::reason).toList());
        }
    }

    @Test
    @DisplayName("FR-4 bounded run list")
    void boundedRunList() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            f.missed(100);
            Run recovery = f.run();
            String problem = f.shopDatabase.sql().sql("""
                    INSERT INTO runs(status,error_code,started_at,finished_at)
                    VALUES ('failed','scan_timeout',now()-interval '1 hour',now()-interval '1 hour') RETURNING id::text""")
                    .query(String.class).single();
            // Quiet scheduled runs follow, as they would every 30 seconds.
            f.shopDatabase.sql().sql("""
                    INSERT INTO runs(status,started_at,finished_at) SELECT 'completed',at,at
                    FROM (SELECT now()+g*interval '30 seconds' AS at FROM generate_series(1,200) g) quiet""").update();
            RunList list = f.runs();
            assertEquals(22, list.runs().size());
            assertEquals(202, list.totalRuns());
            for (int i = 1; i < list.runs().size(); i++) {
                assertFalse(list.runs().get(i).startedAt().isAfter(list.runs().get(i - 1).startedAt()), "runs are not newest first");
            }
            assertEquals(recovery.id(), list.runs().get(20).id(), "quiet runs displaced the recovery");
            assertEquals(1, list.runs().get(20).recovered().size());
            assertEquals(problem, list.runs().get(21).id(), "quiet runs displaced the failure");
        }
    }

    @Test
    @DisplayName("FR-3 scan cursors")
    void scanCursors() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            Map<String, Object> payment = f.missed(100);
            f.proxy.editPages(page -> page.put("next", 1).put("upper", 1));
            Run stuck = f.run();
            f.proxy.restore();
            assertEquals("failed", stuck.status());
            assertEquals("invalid_cursor", stuck.error());

            f.credit(200);
            f.shopDatabase.sql().sql("""
                    INSERT INTO scan_progress(cursor_value,upper_bound) VALUES (7,9)
                    ON CONFLICT (singleton) DO UPDATE SET cursor_value=7,upper_bound=9""").update();
            f.proxy.intercept((call, next) -> call.startsAfter(7) ? FaultProxy.Reply.status(400) : next.forward(call));
            Run run = f.run();
            assertEquals("completed", run.status());
            assertEquals(2, run.scanned(), "a rejected cursor must restart from page one");
            assertEquals(0, f.shopDatabase.count("SELECT count(*) FROM scan_progress"));
            assertEquals(1, f.shopDatabase.count("SELECT count(*) FROM entries WHERE top_up_id=?::uuid", payment.get("shopRef")));
            f.requireBalance(300);
        }
    }

    @Test
    @DisplayName("NFR-2 interrupted run")
    void interruptedRun() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            f.missed(100);
            CountDownLatch entered = new CountDownLatch(1);
            CountDownLatch killed = new CountDownLatch(1);
            f.proxy.intercept((call, next) -> {
                if (!call.method().equals("GET")) {
                    return next.forward(call);
                }
                entered.countDown();
                killed.await(10, TimeUnit.SECONDS);
                return FaultProxy.Reply.DROPPED;
            });
            Run cut = f.startRun().expect(202).as(Run.class);
            Wait.forLatch(entered, Duration.ofSeconds(5), "the scan to reach the operator");
            f.killShop();
            killed.countDown();
            f.proxy.restore();
            f.startShop(false);
            Run next = f.run();
            assertEquals("completed", next.status());
            assertEquals(1, next.recovered().size());
            Run interrupted = f.findRun(cut.id());
            assertEquals("interrupted", interrupted.status());
            assertEquals("interrupted", interrupted.error());
            assertTrue(interrupted.recovered().isEmpty());
            f.requireBalance(100);
        }
    }

    @Test
    @DisplayName("FR-3 periodic scan")
    void periodicScan() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            f.killShop();
            f.startShop(true);
            Wait.until(Duration.ofSeconds(10), "the startup run",
                    () -> f.shopDatabase.count("SELECT count(*) FROM runs WHERE status='completed'") == 1);
            // The startup scan is over, so only the timer can find this payment.
            Map<String, Object> payment = f.missed(100);
            Wait.until(Duration.ofSeconds(45), "the periodic recovery", () -> f.shopDatabase.count(
                    "SELECT count(*) FROM entries WHERE top_up_id=?::uuid AND source='reconciliation'", payment.get("shopRef")) == 1);
            f.requireBalance(100);
        }
    }

    @Test
    @DisplayName("FR-3 FR-4 004 FR-4 a malformed operator record is reported and the scan goes on")
    void malformedRecord() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            Map<String, Object> payment = f.missed(100);
            // A record the shop cannot read comes before the real one on the same page.
            f.proxy.editPages(page -> ((tools.jackson.databind.node.ArrayNode) page.get("payments"))
                    .insertObject(0).put("unexpected", true));
            Run run = f.run();
            f.proxy.restore();
            assertEquals("completed_with_issues", run.status());
            assertEquals(List.of("invalid_record"), run.discrepancies().stream().map(Issue::reason).toList());
            assertEquals(2, run.scanned());
            assertEquals(List.of(payment.get("shopRef")), run.recovered().stream().map(e -> e.topUpId()).toList(),
                    "the bad record hid the payment after it");
            f.requireBalance(100);
        }
    }

    @Test
    @DisplayName("FR-3 NFR-1 004 FR-4 a record outside its page's bounds stops the scan without a credit")
    void recordOutsidePage() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            Map<String, Object> payment = f.missed(100);
            f.proxy.editPages(page -> ((ObjectNode) page.get("payments").get(0)).put("sequence", page.get("upper").asLong() + 1));
            Run stopped = f.run();
            f.proxy.restore();
            assertEquals("failed", stopped.status());
            assertEquals("invalid_cursor", stopped.error());
            assertTrue(stopped.recovered().isEmpty());
            f.requireBalance(0);

            Run next = f.run();
            assertEquals("completed", next.status());
            assertEquals(List.of(payment.get("shopRef")), next.recovered().stream().map(e -> e.topUpId()).toList());
            f.requireBalance(100);
        }
    }

    @Test
    @DisplayName("NFR-1 NFR-2 004 FR-4 a run that cannot store its outcome is taken over once storage recovers")
    void unrecordedOutcome() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            Map<String, Object> payment = f.missed(100);
            f.shopDatabase.sql().sql("""
                    CREATE FUNCTION keep_running() RETURNS trigger LANGUAGE plpgsql AS $$
                    BEGIN RAISE EXCEPTION 'injected run status fault'; END $$""").update();
            String block = "CREATE TRIGGER keep_running BEFORE UPDATE ON runs FOR EACH ROW WHEN (NEW.status <> 'running') "
                    + "EXECUTE FUNCTION keep_running()";
            String unblock = "DROP TRIGGER keep_running ON runs";

            // The scan credits the payment, but the run cannot be marked finished.
            f.shopDatabase.sql().sql(block).update();
            String first = f.startRun().expect(202).as(Run.class).id();
            awaitStorageFailure(f);
            assertEquals("running", f.findRun(first).status());
            f.requireBalance(100);

            f.shopDatabase.sql().sql(unblock).update();
            Run second = f.run();
            assertEquals("completed", second.status());
            assertEquals(1, second.duplicates());
            Run taken = f.findRun(first);
            assertEquals("interrupted", taken.status());
            assertEquals(List.of(payment.get("shopRef")), taken.recovered().stream().map(e -> e.topUpId()).toList(),
                    "the credit lost the run that made it");

            // A run that already failed retries the record on another connection, and gives up as well.
            f.shopDatabase.sql().sql(block).update();
            f.proxy.intercept((call, next) -> call.isListing() ? FaultProxy.Reply.status(500) : next.forward(call));
            String third = f.startRun().expect(202).as(Run.class).id();
            awaitStorageFailure(f);
            f.proxy.restore();
            f.shopDatabase.sql().sql(unblock).update();
            assertEquals("completed", f.run().status());
            assertEquals("interrupted", f.findRun(third).status());

            assertEquals(1, f.shopDatabase.count("SELECT count(*) FROM entries WHERE top_up_id=?::uuid", payment.get("shopRef")));
            f.requireBalance(100);
        }
    }

    /** Waits until the stuck run frees the lock; the next start then fails on the same trigger. */
    private static void awaitStorageFailure(Fixture f) {
        Wait.until(Duration.ofSeconds(15), "a start to fail on storage", () -> {
            Client.Reply reply = f.startRun();
            if (reply.status() == 409) {
                return false;
            }
            reply.expectError(503, "storage_unavailable");
            return true;
        });
    }

    @Test
    @DisplayName("FR-3 NFR-2 004 FR-4 a scheduled run that cannot start does not stop later scheduled runs")
    void scheduledStartFailure() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            f.killShop();
            f.shopDatabase.sql().sql("""
                    CREATE FUNCTION refuse_run() RETURNS trigger LANGUAGE plpgsql AS $$
                    BEGIN RAISE EXCEPTION 'injected run insert fault'; END $$""").update();
            f.shopDatabase.sql().sql("CREATE TRIGGER refuse_run BEFORE INSERT ON runs FOR EACH ROW EXECUTE FUNCTION refuse_run()")
                    .update();
            f.startShop(true);
            Wait.until(Duration.ofSeconds(10), "the startup run to fail",
                    () -> f.shopLog().contains("automatic reconciliation could not start"));
            assertEquals(0, f.shopDatabase.count("SELECT count(*) FROM runs"));
            f.shopDatabase.sql().sql("DROP TRIGGER refuse_run ON runs").update();

            // Only the timer can find this payment, so the schedule must have survived the failure.
            Map<String, Object> payment = f.missed(100);
            Wait.until(Duration.ofSeconds(45), "the next scheduled recovery", () -> f.shopDatabase.count(
                    "SELECT count(*) FROM entries WHERE top_up_id=?::uuid AND source='reconciliation'", payment.get("shopRef")) == 1);
            f.requireBalance(100);
        }
    }
}
