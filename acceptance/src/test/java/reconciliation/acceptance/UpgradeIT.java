package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import reconciliation.acceptance.Views.Account;
import reconciliation.acceptance.Views.Run;
import reconciliation.acceptance.Views.TopUp;

/**
 * Starts the services on databases that the earlier Go version created. It was killed during a scan
 * and during a delivery, with one top-up that the operator had never heard of.
 */
@EnabledIfEnvironmentVariable(named = TestDatabase.VARIABLE, matches = ".+")
class UpgradeIT {

    private static final String LEDGER = "SELECT e::text FROM entries e ORDER BY created_at,id";

    private static String key(int number) {
        return "00000000-0000-4000-9000-%012d".formatted(number);
    }

    private static void restore(TestDatabase database, String dump) throws IOException, SQLException {
        try (InputStream script = UpgradeIT.class.getResourceAsStream("/" + dump);
             Connection connection = database.connect(); var statement = connection.createStatement()) {
            statement.execute(new String(script.readAllBytes(), StandardCharsets.UTF_8));
        }
    }

    /** Everything that enforces a rule, in a form that does not depend on creation order. */
    private static List<String> structure(TestDatabase database) {
        return database.sql().sql("""
                SELECT 'column ' || table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable || ' ' || coalesce(column_default,'')
                FROM information_schema.columns WHERE table_schema='public'
                UNION ALL SELECT 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid)
                FROM pg_constraint WHERE connamespace='public'::regnamespace
                UNION ALL SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname='public'
                UNION ALL SELECT 'trigger ' || pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal
                UNION ALL SELECT 'function ' || regexp_replace(pg_get_functiondef(oid),'\\s+',' ','g')
                FROM pg_proc WHERE pronamespace='public'::regnamespace
                ORDER BY 1""").query(String.class).list();
    }

    private static TopUp topUp(Account account, String id) {
        return account.topUps().stream().filter(row -> row.id().equals(id)).findFirst().orElseThrow();
    }

    @Test
    @DisplayName("NFR-2 databases of the Go version keep working")
    void upgrade() {
        List<String> ledger = new ArrayList<>();
        List<String> shopStructure = new ArrayList<>();
        List<String> operatorStructure = new ArrayList<>();
        try (Fixture f = new Fixture((shop, operator) -> {
            restore(shop, "go-shop.sql");
            restore(operator, "go-operator.sql");
            ledger.addAll(shop.sql().sql(LEDGER).query(String.class).list());
            shopStructure.addAll(structure(shop));
            operatorStructure.addAll(structure(operator));
        }); Fixture fresh = new Fixture()) {
            assertEquals(3, ledger.size());
            assertEquals(shopStructure, structure(f.shopDatabase), "the upgrade changed the shop's schema");
            assertEquals(operatorStructure, structure(f.operatorDatabase), "the upgrade changed the operator's schema");
            assertEquals(shopStructure, structure(fresh.shopDatabase), "a new shop database differs from an old one");
            assertEquals(operatorStructure, structure(fresh.operatorDatabase), "a new operator database differs from an old one");

            String interrupted = f.runs().runs().stream().filter(run -> !run.status().equals("completed"))
                    .map(Run::id).findFirst().orElseThrow();
            List<String> ids = f.shopDatabase.sql().sql("SELECT id::text FROM top_ups ORDER BY intent_key").query(String.class).list();
            String dropped = ids.get(3);
            String undecided = ids.get(4);
            String undelivered = ids.get(5);
            String unregistered = ids.get(6);

            // The interrupted delivery ends one way or the other. It may use up its retries while the shop is still starting.
            Wait.until(Duration.ofSeconds(15), "the interrupted delivery",
                    () -> f.operatorDatabase.count("SELECT count(*) FROM operator_events WHERE state='queued'") == 0);
            Wait.until(Duration.ofSeconds(15), "the late registration", () -> f.operatorDatabase.count(
                    "SELECT count(*) FROM operator_payments WHERE shop_ref=?::uuid AND status='pending'", unregistered) == 1);
            boolean delivered = topUp(f.account(f.shopper), undelivered).status().equals("confirmed");
            f.requireBalance(delivered ? 7450 : 7000);

            // The scan resumes at the saved position, then covers everything from the start.
            Run run = f.run();
            assertEquals("completed", run.status());
            assertEquals(delivered ? List.of(300L) : List.of(300L, 450L),
                    run.recovered().stream().map(Views.Entry::deltaCents).sorted().toList());
            assertEquals(3 + 7, run.scanned());
            assertEquals("interrupted", f.findRun(interrupted).status());
            assertEquals(0, f.shopDatabase.count("SELECT count(*) FROM scan_progress"));
            assertEquals(1, f.runs().notificationIssues().size());

            Account account = f.account(f.shopper);
            assertEquals(7750, account.balanceCents());
            assertEquals("confirmed", topUp(account, dropped).status());
            assertEquals("confirmed", topUp(account, undelivered).status());
            assertEquals("failed", topUp(account, ids.get(2)).status());
            assertEquals("pending", topUp(account, undecided).status());
            assertEquals("pending", topUp(account, unregistered).status());

            // Requests repeated with keys from before the upgrade still have their old results.
            assertEquals(ids.get(0), f.topUp(10000, key(1), 200).id());
            f.startTopUp("{\"amountCents\":9999}", Fixture.key(key(1))).expect(409);
            assertEquals("paid", f.pay(f.shopper, Fixture.FIRST_ORDER, key(101)).expect(200).json().path("status").asString());
            f.pay(f.shopper, Fixture.FIRST_ORDER, key(102)).expectError(409, "already_paid");
            f.pay(f.shopper, Fixture.SECOND_ORDER, key(103)).expectError(409, "insufficient_funds");
            f.requireBalance(7750);

            // Payments from before the upgrade can be decided, and new ones continue the sequence.
            f.decide(undecided, "confirmed", "immediate");
            f.awaitBalance(8150, Duration.ofSeconds(10));
            f.pay(f.shopper, Fixture.SECOND_ORDER, Fixture.uuid()).expect(200);
            f.credit(100);
            f.requireBalance(250);
            assertEquals(8, f.operatorDatabase.count("SELECT max(sequence)::int FROM operator_payments"));
            assertEquals(ledger, f.shopDatabase.sql().sql(LEDGER).query(String.class).list().subList(0, 3), "old entries changed");
            assertTrue(f.shopDatabase.count("SELECT count(*) FROM entries") > 3);
        }
    }
}
