package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import reconciliation.acceptance.Views.Account;
import reconciliation.acceptance.Views.Run;
import reconciliation.acceptance.Views.RunList;
import reconciliation.acceptance.Views.TopUp;

/** Both services with separate databases, a fault proxy between them and signed-in visitors. */
final class Fixture implements AutoCloseable {

    static final String FIRST_ORDER = "00000000-0000-4000-8000-000000000001";
    static final String SECOND_ORDER = "00000000-0000-4000-8000-000000000002";
    static final String OTHER_ORDER = "00000000-0000-4000-8000-000000000003";
    static final String OTHER_OWNER = "00000000-0000-4000-8000-000000000102";

    final TestDatabase shopDatabase;
    final TestDatabase operatorDatabase;
    final FaultProxy proxy;
    final String shopUrl;
    final String operatorUrl;
    final Client shopper;
    final Client other;
    final Client admin;
    final Client operatorAdmin;
    private final int shopPort;
    private final List<ServiceProcess> processes = new ArrayList<>();
    private ServiceProcess shop;

    interface Seed {
        void apply(TestDatabase shop, TestDatabase operator) throws Exception;
    }

    Fixture() {
        this((shop, operator) -> { });
    }

    /** @param seed prepares the databases before either service has ever started */
    Fixture(Seed seed) {
        shopDatabase = new TestDatabase();
        operatorDatabase = new TestDatabase();
        shopPort = freePort();
        int operatorPort = freePort();
        shopUrl = "http://127.0.0.1:" + shopPort;
        operatorUrl = "http://127.0.0.1:" + operatorPort;
        proxy = new FaultProxy(operatorUrl);
        try {
            seed.apply(shopDatabase, operatorDatabase);
            processes.add(ServiceProcess.launch("operator", Map.of("LISTEN_ADDR", "127.0.0.1:" + operatorPort,
                    "DATABASE_URL", operatorDatabase.url(), "SHOP_URL", shopUrl), operatorUrl + "/healthz"));
            startShop(false);
            shopper = login("shopper");
            other = login("other");
            admin = login("admin");
            operatorAdmin = new Client();
            operatorAdmin.post(operatorUrl + "/login", Map.of("username", "admin", "password", ServiceProcess.PASSWORD)).expect(204);
        } catch (Error e) {
            close();
            throw e;
        } catch (Exception e) {
            close();
            throw new IllegalStateException(e);
        }
    }

    private static int freePort() {
        try (ServerSocket socket = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            return socket.getLocalPort();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    void startShop(boolean scheduled) {
        shop = ServiceProcess.launch("shop", Map.of("LISTEN_ADDR", "127.0.0.1:" + shopPort, "DATABASE_URL", shopDatabase.url(),
                "OPERATOR_URL", proxy.url(), "SCHEDULER_DISABLED", Boolean.toString(!scheduled)), shopUrl + "/");
        processes.add(shop);
    }

    void killShop() {
        shop.kill();
    }

    /** What the current shop process has logged so far. */
    String shopLog() {
        return shop.log();
    }

    @Override
    public void close() {
        processes.forEach(ServiceProcess::kill);
        proxy.close();
        shopDatabase.close();
        operatorDatabase.close();
        processes.forEach(ServiceProcess::requireCleanLog);
    }

    static String uuid() {
        return UUID.randomUUID().toString();
    }

    static Map<String, String> key(String key) {
        return Map.of("Idempotency-Key", key);
    }

    Client login(String user) {
        Client client = new Client();
        client.post(shopUrl + "/login", Map.of("username", user, "password", ServiceProcess.PASSWORD)).expect(200);
        return client;
    }

    void manualMode() {
        operatorAdmin.post(operatorUrl + "/demo/mode", Map.of("mode", "manual")).expect(200);
    }

    Client.Reply startTopUp(String body, Map<String, String> headers) {
        return shopper.send("POST", shopUrl + "/api/top-ups", body.getBytes(StandardCharsets.UTF_8), headers);
    }

    TopUp topUp(long amount, String key, int status) {
        return startTopUp("{\"amountCents\":" + amount + "}", key(key)).expect(status).as(TopUp.class);
    }

    TopUp topUp(long amount) {
        return topUp(amount, uuid(), 201);
    }

    void decide(String shopRef, String status, String delivery) {
        operatorAdmin.post(operatorUrl + "/demo/payments/" + shopRef, Map.of("status", status, "delivery", delivery)).expect(200);
    }

    /** The operator's own record, in the shape its notifications have. */
    Map<String, Object> payment(String shopRef) {
        return operatorDatabase.sql().sql("""
                SELECT payment_id::text,shopper_ref::text,amount_cents,currency,status,updated_at
                FROM operator_payments WHERE shop_ref=?::uuid""").param(shopRef)
                .query((row, index) -> {
                    Map<String, Object> payment = new LinkedHashMap<>();
                    payment.put("shopRef", shopRef);
                    payment.put("paymentId", row.getString(1));
                    payment.put("shopperRef", row.getString(2));
                    payment.put("amountCents", row.getLong(3));
                    payment.put("currency", row.getString(4));
                    payment.put("status", row.getString(5));
                    payment.put("updatedAt", row.getObject(6, OffsetDateTime.class).toInstant().toString());
                    return payment;
                }).single();
    }

    static Map<String, Object> with(Map<String, Object> payment, String field, Object value) {
        Map<String, Object> changed = new LinkedHashMap<>(payment);
        changed.put(field, value);
        return changed;
    }

    static Map<String, Object> event(Map<String, Object> payment) {
        return with(payment, "eventId", uuid());
    }

    Client.Reply notify(Client client, Map<String, Object> event) {
        return notify(client, event, Instant.now(), ServiceProcess.SECRET);
    }

    /** Signs independently of the services' own code, so a mistake there cannot hide itself. */
    Client.Reply notify(Client client, Map<String, Object> event, Instant at, String secret) {
        byte[] raw = Client.JSON.writeValueAsBytes(event);
        String timestamp = Long.toString(at.getEpochSecond());
        String signature = hmac(secret, timestamp + "." + new String(raw, StandardCharsets.UTF_8));
        return client.send("POST", shopUrl + "/webhooks/operator", raw, Map.of("X-Timestamp", timestamp, "X-Signature", signature));
    }

    /** Sends raw bytes as a notification, signed with the fixture key and the given timestamp text. */
    Client.Reply notifyRaw(Client client, byte[] raw, String timestamp) {
        String signature = hmac(ServiceProcess.SECRET, timestamp + "." + new String(raw, StandardCharsets.UTF_8));
        return client.send("POST", shopUrl + "/webhooks/operator", raw, Map.of("X-Timestamp", timestamp, "X-Signature", signature));
    }

    static String hmac(String secret, String text) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(text.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Every account read also proves that the balance equals its signed history. */
    Account account(Client client) {
        Account account = client.get(shopUrl + "/api/account").expect(200).as(Account.class);
        long sum = account.entries().stream().mapToLong(Views.Entry::deltaCents).sum();
        assertEquals(sum, account.balanceCents(), "wallet and signed ledger differ");
        assertTrue(sum >= 0, "negative balance");
        return account;
    }

    void requireBalance(long cents) {
        assertEquals(cents, account(shopper).balanceCents());
    }

    void awaitBalance(long cents, Duration limit) {
        Wait.until(limit, "a balance of " + cents, () -> account(shopper).balanceCents() == cents);
    }

    Client.Reply pay(Client client, String order, String key) {
        return client.send("POST", shopUrl + "/api/orders/" + order + "/pay", null, key(key));
    }

    /** Confirms a new top-up without telling the shop. */
    Map<String, Object> missed(long amount) {
        TopUp row = topUp(amount);
        decide(row.id(), "confirmed", "withheld");
        return payment(row.id());
    }

    void credit(long amount) {
        notify(shopper, event(missed(amount))).expect(204);
    }

    Client.Reply startRun() {
        return admin.post(shopUrl + "/api/reconciliations", null);
    }

    RunList runs() {
        return admin.get(shopUrl + "/api/reconciliations").expect(200).as(RunList.class);
    }

    Run findRun(String id) {
        return admin.get(shopUrl + "/api/reconciliations/" + id).expect(200).as(Run.class);
    }

    Run awaitRun(String id) {
        Wait.until(Duration.ofSeconds(30), "run " + id, () -> !findRun(id).status().equals("running"));
        return findRun(id);
    }

    /** Runs a whole reconciliation, allowing the previous one a moment to release the lock. */
    Run run() {
        Run[] started = new Run[1];
        Wait.until(Duration.ofSeconds(3), "the reconciliation lock", () -> {
            Client.Reply reply = startRun();
            if (reply.status() == 409) {
                return false;
            }
            started[0] = reply.expect(202).as(Run.class);
            return true;
        });
        return awaitRun(started[0].id());
    }
}
