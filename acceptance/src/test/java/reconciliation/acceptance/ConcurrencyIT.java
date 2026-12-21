package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import reconciliation.acceptance.Views.TopUp;

/**
 * Java has no counterpart to Go's race detector. This mixes every kind of request instead, to give
 * a race the chance to show up as a wrong result.
 */
@EnabledIfEnvironmentVariable(named = TestDatabase.VARIABLE, matches = ".+")
class ConcurrencyIT {

    private static final int WORKERS = 24;
    private static final int ROUNDS = 8;
    private static final long AMOUNT = 400;

    @Test
    @DisplayName("NFR-1 mixed parallel requests keep every rule")
    void mixedLoad() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            AtomicLong confirmed = new AtomicLong();
            AtomicInteger paid = new AtomicInteger();
            AtomicInteger started = new AtomicInteger();
            Wait.concurrently(WORKERS, worker -> {
                Client own = f.login("shopper");
                for (int round = 0; round < ROUNDS; round++) {
                    switch ((worker + round) % 4) {
                        case 0 -> {
                            String shopRef = register(f, own);
                            f.decide(shopRef, "confirmed", "immediate");
                            confirmed.addAndGet(AMOUNT);
                            Map<String, Object> payment = f.payment(shopRef);
                            f.notify(own, Fixture.event(payment)).expect(204);
                            f.notify(own, Fixture.event(payment)).expect(204);
                        }
                        case 1 -> {
                            f.decide(register(f, own), "confirmed", "withheld");
                            confirmed.addAndGet(AMOUNT);
                        }
                        case 2 -> {
                            String order = worker % 2 == 0 ? Fixture.FIRST_ORDER : Fixture.SECOND_ORDER;
                            int status = f.pay(own, order, Fixture.uuid()).status();
                            assertTrue(status == 200 || status == 409, "HTTP " + status);
                            if (status == 200) {
                                paid.incrementAndGet();
                            }
                        }
                        default -> {
                            int status = f.startRun().status();
                            assertTrue(status == 202 || status == 409, "HTTP " + status);
                            if (status == 202) {
                                started.incrementAndGet();
                            }
                            f.runs();
                        }
                    }
                    f.account(own);
                }
                own.post(f.shopUrl + "/logout", null).expect(204);
                own.get(f.shopUrl + "/api/account").expect(401);
            });
            f.run();

            assertTrue(started.get() > 0);
            f.awaitBalance(confirmed.get() - 8000L * paid.get(), Duration.ofSeconds(20));
            assertEquals(paid.get(), f.shopDatabase.count("SELECT count(*) FROM orders WHERE status='paid'"));
            assertEquals(confirmed.get() / AMOUNT, f.shopDatabase.count("SELECT count(*) FROM entries WHERE top_up_id IS NOT NULL"));
            assertEquals(0, f.shopDatabase.count("SELECT count(*) FROM top_ups WHERE status<>'confirmed'"));
            assertEquals(0, f.shopDatabase.count("SELECT count(*) FROM discrepancies"));
            assertEquals(0, f.shopDatabase.count("""
                    SELECT count(*) FROM runs a JOIN runs b ON a.id<>b.id
                    AND a.started_at<=b.started_at AND a.finished_at>b.started_at"""), "two runs overlapped");
            assertEquals(started.get() + 1, f.shopDatabase.count("SELECT count(*) FROM runs WHERE status='completed'"));
        }
    }

    /** A busy operator may leave the registration to the background loop, which is not a failure. */
    private static String register(Fixture f, Client client) {
        Client.Reply reply = client.send("POST", f.shopUrl + "/api/top-ups",
                ("{\"amountCents\":" + AMOUNT + "}").getBytes(), Fixture.key(Fixture.uuid()));
        assertTrue(reply.status() == 201 || reply.status() == 202, "HTTP " + reply.status() + " " + reply.text());
        String shopRef = reply.as(TopUp.class).id();
        Wait.until(Duration.ofSeconds(15), "the registration",
                () -> f.operatorDatabase.count("SELECT count(*) FROM operator_payments WHERE shop_ref=?::uuid", shopRef) == 1);
        return shopRef;
    }
}
