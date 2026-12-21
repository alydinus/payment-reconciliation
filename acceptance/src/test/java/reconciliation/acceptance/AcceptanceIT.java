package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static reconciliation.acceptance.Fixture.FIRST_ORDER;
import static reconciliation.acceptance.Fixture.OTHER_ORDER;
import static reconciliation.acceptance.Fixture.SECOND_ORDER;
import static reconciliation.acceptance.Fixture.event;
import static reconciliation.acceptance.Fixture.uuid;
import static reconciliation.acceptance.Fixture.with;

import com.sun.net.httpserver.HttpServer;
import java.sql.Connection;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import reconciliation.acceptance.Views.Account;
import reconciliation.acceptance.Views.Attempt;
import reconciliation.acceptance.Views.Entry;
import reconciliation.acceptance.Views.Run;
import reconciliation.acceptance.Views.TopUp;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

/** The main acceptance criteria, end to end against real PostgreSQL and real processes. */
@EnabledIfEnvironmentVariable(named = TestDatabase.VARIABLE, matches = ".+")
class AcceptanceIT {

    private static final long RECONCILIATION_LOCK = 79100301;

    @Test
    @DisplayName("AC-1 AC-2 top-up lifecycle")
    void topUpLifecycle() {
        try (Fixture f = new Fixture()) {
            for (String bad : List.of("0", "-1", "\"bad\"", "1000001", "0.01")) {
                f.startTopUp("{\"amountCents\":" + bad + "}", Fixture.key(uuid())).expect(400);
            }
            assertTrue(f.account(f.shopper).topUps().isEmpty(), "invalid requests created top-ups");

            TopUp row = f.topUp(10000);
            Account before = f.account(f.shopper);
            assertEquals("pending", row.status());
            assertEquals("pending", before.topUps().getFirst().status());
            assertEquals(0, before.balanceCents());

            f.awaitBalance(10000, Duration.ofSeconds(5));
            Account after = f.account(f.shopper);
            assertEquals(1, after.entries().size());
            assertEquals("notification", after.entries().getFirst().source());
            assertEquals("confirmed", after.topUps().getFirst().status());
            Instant confirmed = Instant.parse((String) f.payment(row.id()).get("updatedAt"));
            Duration latency = Duration.between(confirmed, after.entries().getFirst().createdAt());
            assertTrue(!latency.isNegative() && latency.compareTo(Duration.ofSeconds(2)) <= 0, "credit latency " + latency);

            f.manualMode();
            TopUp failed = f.topUp(100);
            f.decide(failed.id(), "failed", "immediate");
            Wait.until(Duration.ofSeconds(4), "failed status", () -> {
                TopUp newest = f.account(f.shopper).topUps().getFirst();
                return newest.id().equals(failed.id()) && newest.status().equals("failed");
            });
            assertEquals(1, f.account(f.shopper).entries().size());
            f.requireBalance(10000);
        }
    }

    @Test
    @DisplayName("AC-3 restart recovery")
    void restartRecovery() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            TopUp row = f.topUp(413);
            f.killShop();
            f.decide(row.id(), "confirmed", "dropped");
            long started = System.nanoTime();
            f.startShop(true);
            f.awaitBalance(413, Duration.ofSeconds(60).minusNanos(System.nanoTime() - started));
            long elapsed = System.nanoTime() - started;
            List<Run> runs = f.runs().runs();
            assertEquals(1, runs.size(), "expected only the startup run");
            Run run = f.awaitRun(runs.getFirst().id());
            assertEquals(1, run.recovered().size());
            Entry credit = run.recovered().getFirst();
            assertEquals(row.id(), credit.topUpId());
            assertEquals(413, credit.deltaCents());
            assertNotNull(credit.createdAt());
            assertEquals(run.id(), credit.runId());
            System.out.printf("automatic recovery after restart took %d ms%n", elapsed / 1_000_000);
        }
    }

    @Test
    @DisplayName("AC-4 AC-5 deduplication")
    void deduplication() throws Exception {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            TopUp normal = f.topUp(200);
            f.decide(normal.id(), "confirmed", "immediate");
            f.awaitBalance(200, Duration.ofSeconds(4));
            TopUp missed = f.topUp(300);
            f.decide(missed.id(), "confirmed", "withheld");
            Run first = f.run();
            Run second = f.run();
            assertEquals(1, first.recovered().size());
            assertEquals(missed.id(), first.recovered().getFirst().topUpId());
            assertTrue(second.recovered().isEmpty(), "recovered twice");
            for (int replay = 1; replay <= 2; replay++) {
                int delivered = replay;
                f.decide(missed.id(), "", "replay");
                Wait.until(Duration.ofSeconds(4), "operator replay acknowledgement", () -> f.operatorDatabase.count("""
                        SELECT count(*) FROM operator_events e JOIN operator_payments p ON p.payment_id=e.payment_id
                        WHERE p.shop_ref=?::uuid AND e.state='delivered'""", missed.id()) == delivered);
            }
            Account replayed = f.account(f.shopper);
            assertEquals(500, replayed.balanceCents());
            assertEquals(2, replayed.entries().size());
            assertEquals(first.id(), replayed.entries().get(0).runId());
            assertEquals("notification", replayed.entries().get(1).source());

            // Another process may hold the lock before it has published its run.
            try (Connection lock = f.shopDatabase.connect(); var statement = lock.createStatement()) {
                statement.execute("SELECT pg_advisory_lock(" + RECONCILIATION_LOCK + ")");
                JsonNode busy = f.startRun().expectError(409, "run_busy").json();
                assertFalse(busy.has("id"), "an unpublished run has no ID");
            }

            TopUp row = f.topUp(555);
            f.decide(row.id(), "confirmed", "withheld");
            Map<String, Object> payment = f.payment(row.id());
            CountDownLatch entered = new CountDownLatch(1);
            CountDownLatch release = new CountDownLatch(1);
            f.proxy.intercept((call, next) -> {
                if (call.isListing()) {
                    entered.countDown();
                    release.await(10, TimeUnit.SECONDS);
                }
                return next.forward(call);
            });
            Run started = f.startRun().expect(202).as(Run.class);
            Wait.forLatch(entered, Duration.ofSeconds(3), "the scan to reach the listing");
            assertEquals(started.id(), f.startRun().expectError(409, "run_busy").json().get("id").asString());

            Client.Reply[] replies = new Client.Reply[4];
            Wait.concurrently(replies.length + 1, i -> {
                if (i == replies.length) {
                    release.countDown();
                } else {
                    replies[i] = f.notify(f.shopper, event(payment));
                }
            });
            for (Client.Reply reply : replies) {
                reply.expect(204);
            }
            Run run = f.awaitRun(started.id());
            Account raced = f.account(f.shopper);
            Entry credit = raced.entries().getFirst();
            assertEquals(3, raced.entries().size());
            assertEquals(1055, raced.balanceCents());
            assertEquals(row.id(), credit.topUpId());
            if (credit.source().equals("reconciliation")) {
                assertEquals(1, run.recovered().size());
                assertEquals(run.id(), credit.runId());
            } else {
                assertEquals("notification", credit.source());
                assertTrue(run.recovered().isEmpty(), "the run claims a credit it did not make");
            }
        }
    }

    @Test
    @DisplayName("AC-6 AC-7 AC-8 order races")
    void orderRaces() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            Client peer = f.login("shopper");
            Client[] clients = {f.shopper, peer};
            for (int race = 0; race < 50; race++) {
                String[] orders = {uuid(), uuid()};
                f.shopDatabase.sql().sql("INSERT INTO orders(id,shopper_id,price_cents) VALUES (?::uuid,'shopper',8000),(?::uuid,'shopper',8000)")
                        .params(orders[0], orders[1]).update();
                f.credit(race == 0 ? 10000 : 8000);
                f.requireBalance(10000);
                Client.Reply[] replies = new Client.Reply[2];
                Wait.concurrently(2, i -> replies[i] = f.pay(clients[i], orders[i], uuid()));
                int winner = replies[1].status() == 200 ? 1 : 0;
                assertEquals("paid", replies[winner].expect(200).as(Attempt.class).status());
                assertEquals("insufficient_funds", replies[1 - winner].expect(409).as(Attempt.class).error());

                Account view = f.account(f.shopper);
                assertEquals(1, view.entries().stream()
                        .filter(e -> orders[winner].equals(e.orderId()) && e.deltaCents() == -8000).count());
                assertTrue(view.entries().stream().noneMatch(e -> orders[1 - winner].equals(e.orderId())), "unpaid order was charged");
                assertEquals(2, f.shopDatabase.count("SELECT count(*) FROM attempts WHERE order_id IN (?::uuid,?::uuid)", orders[0], orders[1]));
                assertEquals((race + 1) * 2, view.attempts().size());
                assertEquals(2000, view.balanceCents());
                assertEquals("paid", stateOf(view, orders[winner]));
                assertEquals("unpaid", stateOf(view, orders[1 - winner]));
            }
            System.out.println("50/50 races: one successful debit, one insufficient-funds rejection, 2000 cents remaining");

            Attempt insufficient = f.pay(f.shopper, FIRST_ORDER, uuid()).expectError(409, "insufficient_funds").as(Attempt.class);
            f.credit(6000);
            String key = uuid();
            // Only this relay sees the committed success. The shopper's connection breaks, so the
            // shopper has to retry with the same intent.
            HttpServer lossy = FaultProxy.serve(call -> {
                Client.Reply committed = f.pay(peer, FIRST_ORDER, key);
                return committed.status() == 200 ? FaultProxy.Reply.DROPPED : FaultProxy.Reply.status(committed.status());
            });
            try {
                assertNotNull(f.shopper.post(FaultProxy.url(lossy), null).failure(), "expected a lost response");
            } finally {
                lossy.stop(0);
            }
            Attempt paid = f.pay(f.shopper, FIRST_ORDER, key).expect(200).as(Attempt.class);
            Attempt again = f.pay(f.shopper, FIRST_ORDER, key).expect(200).as(Attempt.class);
            assertEquals("paid", paid.status());
            assertEquals(paid, again, "attempt replay changed the response");
            f.pay(f.shopper, FIRST_ORDER, uuid()).expectError(409, "already_paid");

            Account view = f.account(f.shopper);
            assertEquals(0, view.balanceCents());
            assertEquals(-8000, view.entries().get(0).deltaCents());
            assertEquals(6000, view.entries().get(1).deltaCents());
            List<String> attempts = view.attempts().stream().map(Attempt::id).toList();
            assertTrue(attempts.containsAll(List.of(paid.id(), insufficient.id())), "history is missing an attempt");

            f.credit(8000);
            Client.Reply[] replies = new Client.Reply[2];
            Wait.concurrently(2, i -> replies[i] = f.pay(clients[i], SECOND_ORDER, uuid()));
            int winner = replies[1].status() == 200 ? 1 : 0;
            replies[winner].expect(200);
            replies[1 - winner].expectError(409, "already_paid");
            f.requireBalance(0);
        }
    }

    private static String stateOf(Account account, String order) {
        return account.orders().stream().filter(o -> o.id().equals(order)).findFirst().orElseThrow().status();
    }

    @Test
    @DisplayName("AC-9 AC-14 untrusted and stale evidence")
    void untrustedEvidence() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            TopUp row = f.topUp(101);
            Map<String, Object> good = with(f.payment(row.id()), "status", "confirmed");
            f.notify(f.shopper, event(good), Instant.now(), "untrusted-test-key").expect(401);
            f.notify(f.shopper, event(good), Instant.now().minusSeconds(360), ServiceProcess.SECRET).expect(401);
            for (Map<String, Object> bad : List.of(
                    with(good, "shopRef", uuid()), with(good, "shopRef", "malformed\0ref"), with(good, "paymentId", uuid()),
                    with(good, "shopperRef", Fixture.OTHER_OWNER), with(good, "amountCents", 102), with(good, "currency", "EUR"))) {
                f.notify(f.shopper, event(bad)).expect(409);
            }
            f.pay(f.other, FIRST_ORDER, uuid()).expect(404);
            f.pay(f.shopper, OTHER_ORDER, uuid()).expect(404);
            f.shopper.post(f.shopUrl + "/api/reconciliations", null).expect(403);
            f.admin.get(f.shopUrl + "/api/account").expect(403);
            f.shopper.get(f.operatorUrl + "/demo/payments").expect(401);
            Account stranger = f.account(f.other);
            assertTrue(stranger.topUps().isEmpty());
            assertEquals(List.of(OTHER_ORDER), stranger.orders().stream().map(Views.Order::id).toList());
            f.requireBalance(0);
            assertEquals("pending", f.account(f.shopper).topUps().getFirst().status());

            f.decide(row.id(), "confirmed", "withheld");
            f.notify(f.shopper, event(good)).expect(204);
            TopUp failed = f.topUp(105);
            f.decide(failed.id(), "failed", "withheld");
            Map<String, Object> failure = f.payment(failed.id());
            f.notify(f.shopper, event(failure)).expect(204);
            for (Map<String, Object> opposite : List.of(with(good, "status", "failed"), with(failure, "status", "confirmed"))) {
                f.notify(f.shopper, event(opposite)).expect(409);
                f.notify(f.shopper, event(with(opposite, "status", "pending"))).expect(204);
            }

            for (String state : List.of("bad_amount", "stale", "contradiction")) {
                f.proxy.editPages(page -> {
                    for (JsonNode node : page.get("payments")) {
                        ObjectNode payment = (ObjectNode) node;
                        switch (state) {
                            case "bad_amount" -> payment.put("amountCents", payment.get("amountCents").asLong() + 1);
                            case "stale" -> payment.put("status", "pending");
                            default -> payment.put("status", payment.get("status").asString().equals("confirmed") ? "failed" : "confirmed");
                        }
                    }
                });
                Run run = f.run();
                f.proxy.restore();
                assertEquals(state.equals("stale") ? 0 : 2, run.discrepancies().size(), state);
                assertTrue(run.recovered().isEmpty(), state);
            }
            Account view = f.account(f.shopper);
            assertEquals(101, view.balanceCents());
            assertEquals(1, view.entries().size());
            assertEquals("failed", view.topUps().get(0).status());
            assertEquals("confirmed", view.topUps().get(1).status());
        }
    }

    @Test
    @DisplayName("AC-10 failed page")
    void failedPage() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            List<TopUp> rows = new ArrayList<>();
            for (int i = 0; i < 105; i++) {
                rows.add(f.topUp(100));
            }
            f.decide(rows.get(1).id(), "confirmed", "withheld");
            f.decide(rows.get(104).id(), "confirmed", "withheld");
            f.proxy.intercept((call, next) -> {
                if (call.isListing() && call.startsAfter(50)) {
                    return FaultProxy.Reply.status(503);
                }
                FaultProxy.Reply reply = next.forward(call);
                if (!call.isListing()) {
                    return reply;
                }
                ObjectNode page = (ObjectNode) Client.JSON.readTree(reply.body());
                ((ObjectNode) page.get("payments").get(0)).put("shopRef", "malformed\0ref");
                return new FaultProxy.Reply(200, Client.JSON.writeValueAsBytes(page));
            });
            Run failed = f.run();
            f.proxy.restore();
            assertEquals("failed", failed.status());
            assertNotNull(failed.error());
            assertEquals(50, failed.scanned());
            assertEquals(1, failed.discrepancies().size());
            assertEquals(List.of(rows.get(1).id()), failed.recovered().stream().map(Entry::topUpId).toList());

            f.decide(rows.get(0).id(), "confirmed", "withheld");
            AtomicBoolean seen = new AtomicBoolean();
            // The next run must resume at the failed page. Starting anywhere else fails here.
            f.proxy.intercept((call, next) -> call.isListing() && !seen.getAndSet(true) && !call.startsAfter(50)
                    ? FaultProxy.Reply.status(500) : next.forward(call));
            Run recovered = f.run();
            assertEquals("completed", recovered.status());
            assertEquals(2, recovered.recovered().size());
            f.requireBalance(300);
        }
    }

    @Test
    @DisplayName("AC-11 burst and replay")
    void burst() throws Exception {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            List<Map<String, Object>> records = new ArrayList<>();
            for (int i = 0; i < 100; i++) {
                records.add(f.missed(100));
            }
            Thread.sleep(250);
            for (String phase : List.of("burst", "replay")) {
                deliverAll(f, records, phase);
                Account view = f.account(f.shopper);
                assertEquals(10000, view.balanceCents(), phase);
                assertEquals(100, view.entries().size(), phase);
                for (Entry entry : view.entries()) {
                    assertEquals("notification", entry.source());
                    assertNull(entry.runId());
                    assertEquals(100, entry.deltaCents());
                }
            }
        }
    }

    private static void deliverAll(Fixture f, List<Map<String, Object>> records, String phase) {
        long[] times = new long[records.size()];
        AtomicInteger retries = new AtomicInteger();
        AtomicInteger failures = new AtomicInteger();
        AtomicInteger exhausted = new AtomicInteger();
        long started = System.nanoTime();
        Wait.concurrently(20, worker -> {
            Client client = new Client();
            for (int i = worker; i < records.size(); i += 20) {
                long begin = System.nanoTime();
                Map<String, Object> event = event(records.get(i));
                for (int attempt = 0; attempt < 4; attempt++) {
                    if (attempt > 0) {
                        retries.incrementAndGet();
                        Thread.sleep(10L << attempt);
                    }
                    Client.Reply reply = f.notify(client, event);
                    if (reply.status() == 204) {
                        break;
                    }
                    failures.incrementAndGet();
                    if (attempt == 3 || (reply.failure() == null && reply.status() < 500)) {
                        exhausted.incrementAndGet();
                        break;
                    }
                }
                times[i] = System.nanoTime() - begin;
            }
        });
        long elapsed = System.nanoTime() - started;
        Arrays.sort(times);
        System.out.printf("%s: clients=20 deliveries=100 elapsed=%.2fms p50=%.2fms p95=%.2fms max=%.2fms errors=%d retries=%d exhausted=%d%n",
                phase, elapsed / 1e6, times[49] / 1e6, times[94] / 1e6, times[99] / 1e6, failures.get(), retries.get(), exhausted.get());
        assertEquals(0, exhausted.get(), "a delivery used up its retries");
    }

    @Test
    @DisplayName("AC-12 commit boundaries")
    void commitBoundaries() throws Exception {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            // The operator creates the payment, but its reply is lost before the shop can bind it.
            f.proxy.intercept((call, next) -> {
                FaultProxy.Reply reply = next.forward(call);
                return call.method().equals("PUT") && reply.status() < 300 ? FaultProxy.Reply.status(503) : reply;
            });
            String key = uuid();
            TopUp row = f.topUp(707, key, 202);
            Object paymentId = f.payment(row.id()).get("paymentId");
            f.killShop();
            f.proxy.restore();
            f.startShop(false);
            assertEquals(row.id(), f.topUp(707, key, 200).id());
            assertEquals(paymentId, f.payment(row.id()).get("paymentId"), "intent replay created a duplicate payment");
            f.startTopUp("{\"amountCents\":708}", Fixture.key(key)).expectError(409, "key_conflict");
            f.decide(row.id(), "confirmed", "withheld");
            Map<String, Object> event = event(f.payment(row.id()));

            // Fail the last status write, after the wallet and ledger writes of the same transaction.
            f.shopDatabase.sql().sql("""
                    CREATE FUNCTION reject_credit_status() RETURNS trigger LANGUAGE plpgsql AS $$
                    BEGIN IF NEW.status='confirmed' THEN RAISE EXCEPTION 'injected credit fault'; END IF; RETURN NEW; END $$""").update();
            f.shopDatabase.sql().sql("""
                    CREATE TRIGGER reject_credit_status BEFORE UPDATE ON top_ups
                    FOR EACH ROW EXECUTE FUNCTION reject_credit_status()""").update();
            Run before = f.run();
            assertEquals("failed", before.status());
            assertTrue(before.recovered().isEmpty(), "partial recovery recorded");
            f.notify(f.shopper, event).expect(503);
            requireNoCredit(f);

            // Block the same write instead, then kill the process while its transaction is open.
            f.shopDatabase.sql().sql("""
                    CREATE OR REPLACE FUNCTION reject_credit_status() RETURNS trigger LANGUAGE plpgsql AS $$
                    BEGIN IF NEW.status='confirmed' THEN PERFORM pg_advisory_xact_lock(79100302); END IF; RETURN NEW; END $$""").update();
            try (Connection lock = f.shopDatabase.connect(); var statement = lock.createStatement()) {
                lock.setAutoCommit(false);
                statement.execute("SELECT pg_advisory_xact_lock(79100302)");
                CompletableFuture<Client.Reply> reply = CompletableFuture.supplyAsync(() -> f.notify(f.shopper, event));
                Wait.until(Duration.ofSeconds(4), "the credit to reach the blocked status update", () -> f.shopDatabase.count("""
                        SELECT count(*) FROM pg_locks l JOIN pg_database d ON d.oid=l.database WHERE d.datname=current_database()
                        AND locktype='advisory' AND classid=0 AND objid=79100302 AND NOT granted""") == 1);
                f.killShop();
                assertNotNull(reply.get().failure(), "a killed process returned a credit response");
                lock.rollback();
            }
            f.shopDatabase.sql().sql("DROP TRIGGER reject_credit_status ON top_ups").update();
            f.startShop(false);
            requireNoCredit(f);

            HttpServer lossy = FaultProxy.serve(call -> {
                Client.Reply committed = f.notify(f.shopper, event);
                return committed.status() == 204 ? FaultProxy.Reply.DROPPED : FaultProxy.Reply.status(committed.status());
            });
            try {
                assertNotNull(f.shopper.post(FaultProxy.url(lossy), null).failure(), "the acknowledgement was not interrupted");
            } finally {
                lossy.stop(0);
            }
            f.killShop();
            f.startShop(false);
            f.notify(f.shopper, event).expect(204);
            Account view = f.account(f.shopper);
            assertEquals(707, view.balanceCents());
            assertEquals(1, view.entries().size());
            assertNull(view.entries().getFirst().runId());
            assertEquals("confirmed", view.topUps().getFirst().status());
            assertEquals(1, f.operatorDatabase.count("SELECT count(*) FROM operator_payments"));
        }
    }

    private static void requireNoCredit(Fixture f) {
        Account view = f.account(f.shopper);
        assertEquals(0, view.balanceCents());
        assertTrue(view.entries().isEmpty(), "partial credit left behind");
        assertEquals("pending", view.topUps().getFirst().status());
    }

    @Test
    @DisplayName("AC-15 registration isolation")
    void registrationIsolation() throws Exception {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            TopUp head = f.topUp(100);
            TopUp tail = head;
            for (int i = 1; i < 500; i++) {
                tail = f.topUp(100);
            }
            f.decide(tail.id(), "confirmed", "dropped");
            AtomicInteger puts = new AtomicInteger();
            f.proxy.intercept((call, next) -> {
                if (call.method().equals("PUT")) {
                    puts.incrementAndGet();
                    Thread.sleep(3000);
                    return FaultProxy.Reply.DROPPED;
                }
                return next.forward(call);
            });
            // Unrelated intents that are due at once, so that both workers compete with the
            // startup scan while the listing stays healthy.
            f.shopDatabase.sql().sql("""
                    INSERT INTO top_ups(shopper_id,intent_key,amount_cents)
                    SELECT 'other',gen_random_uuid(),100 FROM generate_series(1,20)""").update();
            String unregistered = "SELECT count(*) FROM top_ups WHERE shopper_id='other' AND operator_id IS NULL";
            f.killShop();
            long started = System.nanoTime();
            f.startShop(true);
            f.awaitBalance(100, Duration.ofSeconds(60).minusNanos(System.nanoTime() - started));
            long elapsed = System.nanoTime() - started;
            Run run = f.awaitRun(f.runs().runs().getFirst().id());
            assertEquals("completed", run.status());
            assertEquals(500, run.scanned());
            assertEquals(List.of(tail.id()), run.recovered().stream().map(Entry::topUpId).toList());
            assertEquals(20, f.shopDatabase.count(unregistered));
            assertNotEquals(0, puts.get());
            int scan = f.shopDatabase.count(
                    "SELECT (extract(epoch FROM finished_at-started_at)*1000)::int FROM runs WHERE id=?::uuid", run.id());
            System.out.printf("scanned 500 records in %d ms, recovered the last credit %d ms after launch, %d failing registrations started%n",
                    scan, elapsed / 1_000_000, puts.get());
            f.proxy.restore();
            Wait.until(Duration.ofSeconds(20), "queued registrations to retry", () -> f.shopDatabase.count(unregistered) == 0);

            // A lock on the last top-up forces a scan deadline without slowing the listing.
            f.killShop();
            f.startShop(false);
            TopUp late = f.topUp(100);
            f.decide(late.id(), "confirmed", "dropped");
            try (Connection lock = f.shopDatabase.connect(); var statement = lock.createStatement()) {
                lock.setAutoCommit(false);
                statement.execute("SELECT id FROM top_ups WHERE id='" + late.id() + "' FOR UPDATE");
                Run current = f.startRun().expect(202).as(Run.class);
                Wait.until(Duration.ofSeconds(5), "a checkpoint before the deadline", () -> f.shopDatabase.count(
                        "SELECT count(*) FROM scan_progress WHERE cursor_value=500") == 1);
                f.decide(head.id(), "confirmed", "dropped");
                Run timedOut = f.awaitRun(current.id());
                assertEquals("failed", timedOut.status());
                assertEquals("scan_timeout", timedOut.error());
                assertTrue(timedOut.recovered().isEmpty());
                lock.rollback();
            }
            Run resumed = f.run();
            assertEquals("completed", resumed.status());
            assertEquals(2, resumed.recovered().size());
            assertEquals(542, resumed.scanned());
            f.requireBalance(300);
        }
    }
}
