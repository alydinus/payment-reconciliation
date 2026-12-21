package reconciliation.operator;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

import com.sun.net.httpserver.HttpServer;
import jakarta.servlet.http.Cookie;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpMethod;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import reconciliation.common.Database;
import reconciliation.common.Json;
import reconciliation.common.Outbound;
import reconciliation.common.Signatures;
import reconciliation.common.Workers;

/** AC-3, AC-4, AC-10, AC-12 and AC-14: exercises the operator independently of the shop. */
@EnabledIfEnvironmentVariable(named = OperatorContractTest.VARIABLE, matches = ".+")
class OperatorContractTest {

    static final String VARIABLE = "TEST_OPERATOR_DATABASE_URL";
    private static final Duration LIMIT = Duration.ofSeconds(5);
    private static final String SECRET = "test-secret";

    private final String schema = "operator_test_" + UUID.randomUUID().toString().replace("-", "");
    private Database root;
    private Database database;
    private MockMvc operator;

    @BeforeEach
    void open() {
        String url = System.getenv(VARIABLE);
        root = Database.open(url, "operator-test-root", 1);
        root.transact(LIMIT, sql -> sql.sql("CREATE SCHEMA " + schema).update());
        database = Database.open(url + (url.contains("?") ? "&" : "?") + "search_path=" + schema, "operator-test", 24);
        database.applySchema();
        operator = AuthenticationTest.service(new Payments(database, Duration.ofSeconds(2)), new Access("service", "admin", "session"));
    }

    @AfterEach
    void close() {
        database.close();
        root.transact(LIMIT, sql -> sql.sql("DROP SCHEMA " + schema + " CASCADE").update());
        root.close();
    }

    private byte[] call(String method, String path, Object payload, int status) throws Exception {
        MockHttpServletResponse response = operator.perform(request(HttpMethod.valueOf(method), path)
                .content(payload == null ? new byte[0] : Json.write(payload))
                .header("Authorization", "Bearer service").cookie(new Cookie("operator_session", "session")))
                .andReturn().getResponse();
        assertEquals(status, response.getStatus(), method + " " + path + " " + response.getContentAsString());
        return response.getContentAsByteArray();
    }

    private static Registration registration() {
        return new Registration(UUID.randomUUID().toString(), UUID.randomUUID().toString(), 100, "USD");
    }

    private Payment register(Registration input, int status) throws Exception {
        byte[] body = call("PUT", "/payments/" + input.shopRef(), input, status);
        return status < 400 ? Json.read(body, Payment.class) : null;
    }

    private void decide(Registration payment, String status, String delivery, int expected) throws Exception {
        call("POST", "/demo/payments/" + payment.shopRef(), Map.of("status", status, "delivery", delivery), expected);
    }

    private void manualMode() throws Exception {
        call("POST", "/demo/mode", Map.of("mode", "manual"), 200);
    }

    private Delivery delivery(String shopUrl) {
        return new Delivery(database, new Outbound(), shopUrl, "service", SECRET);
    }

    private interface Shop {
        int receive(String path, String timestamp, String signature, byte[] body) throws Exception;
    }

    private static HttpServer serve(Shop shop) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            try (exchange) {
                exchange.sendResponseHeaders(shop.receive(exchange.getRequestURI().getPath(),
                        exchange.getRequestHeaders().getFirst("X-Timestamp"), exchange.getRequestHeaders().getFirst("X-Signature"),
                        exchange.getRequestBody().readAllBytes()), -1);
            } catch (Exception e) {
                throw new IOException(e);
            }
        });
        server.start();
        return server;
    }

    private static String url(HttpServer server) {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @Test
    @DisplayName("FR-7 the controls report the stored mode")
    void mode() throws Exception {
        for (String mode : List.of("auto", "manual")) {
            assertEquals("{\"Mode\":\"" + mode + "\"}", new String(call("POST", "/demo/mode", Map.of("mode", mode), 200)));
            assertEquals(mode, Json.read(call("GET", "/demo/payments", null, 200), Payments.Overview.class).mode());
        }
    }

    @Test
    @DisplayName("AC-12 registration replays and rejects changes")
    void registrationReplay() throws Exception {
        manualMode();
        Registration input = registration();
        Payment created = register(input, 201);
        assertEquals("pending", created.status());
        assertNotNull(created.paymentId());
        assertEquals(created.paymentId(), register(input, 200).paymentId());
        register(new Registration(input.shopRef(), input.shopperRef(), 101, "USD"), 409);
    }

    @Test
    @DisplayName("AC-10 paging keeps the bound of its first page")
    void paging() throws Exception {
        manualMode();
        Payment first = register(registration(), 201);
        Registration second = registration();
        register(second, 201);
        Payments.Page page = Json.read(call("GET", "/payments?limit=1", null, 200), Payments.Page.class);
        assertEquals(1, page.payments().size());
        assertEquals(first.sequence(), page.next());
        assertTrue(page.upper() > first.sequence());
        register(registration(), 201);
        Payments.Page rest = Json.read(call("GET", "/payments?after=" + page.next() + "&upper=" + page.upper(), null, 200), Payments.Page.class);
        assertEquals(List.of(second.shopRef()), rest.payments().stream().map(Payment::shopRef).toList());
        assertEquals(0, rest.next());
        for (String invalid : List.of("after=-1", "after=x", "after=", "limit=0", "limit=501", "after=3&upper=2", "after=99")) {
            call("GET", "/payments?" + invalid, null, 400);
        }
    }

    @Test
    @DisplayName("AC-3 AC-4 AC-14 withheld, dropped and replayed notifications")
    void replay() throws Exception {
        manualMode();
        Registration input = registration();
        Payment payment = register(input, 201);
        Registration second = registration();
        register(second, 201);
        decide(input, "confirmed", "withheld", 200);
        decide(input, "confirmed", "withheld", 200);
        decide(second, "failed", "dropped", 200);
        decide(input, "failed", "immediate", 409);
        decide(second, "", "replay", 409);
        assertEquals(0, count("SELECT count(*) FROM operator_events WHERE state='queued'"));
        assertEquals(2, count("SELECT count(*) FROM operator_events"));
        decide(input, "", "replay", 200);

        BlockingQueue<Notification> received = new LinkedBlockingQueue<>();
        HttpServer shop = serve((path, timestamp, signature, body) -> {
            if (!path.equals("/webhooks/operator") || !Signatures.verify(SECRET, signature, Signatures.webhook(timestamp, body))) {
                return 400;
            }
            received.add(Json.read(body, Notification.class));
            return 204;
        });
        Workers worker = new Workers(List.of(delivery(url(shop))));
        worker.start();
        try {
            Notification original = received.poll(10, TimeUnit.SECONDS);
            assertNotNull(original, "the withheld notification did not arrive");
            assertEquals("confirmed", original.status());
            assertEquals(payment.paymentId(), original.paymentId());
            decide(input, "", "replay", 200);
            Notification again = received.poll(10, TimeUnit.SECONDS);
            assertNotNull(again, "the replayed notification did not arrive");
            assertEquals(payment.paymentId(), again.paymentId());
            assertNotEquals(original.eventId(), again.eventId());
        } finally {
            worker.stop();
            shop.stop(0);
        }
    }

    @Test
    @DisplayName("AC-11 expired leases consume the delivery budget")
    void expiredLeases() throws Exception {
        manualMode();
        Registration input = registration();
        register(input, 201);
        decide(input, "confirmed", "immediate", 200);
        Delivery delivery = delivery("http://127.0.0.1:1");
        String eventId = null;
        for (int expected = 1; expected <= 4; expected++) {
            Delivery.Job job = delivery.claim().orElseThrow();
            assertEquals(input.shopRef(), job.notification().shopRef());
            assertEquals(expected, job.attempt());
            assertTrue(eventId == null || eventId.equals(job.notification().eventId()));
            eventId = job.notification().eventId();
            assertEquals(Optional.empty(), delivery.claim(), "a leased job was handed out twice");
            // Model a lost completion update by expiring the lease directly.
            int expired = database.transact(LIMIT, sql -> sql.sql("UPDATE operator_events SET available_at=now() WHERE event_id=?::uuid AND lease_id=?")
                    .params(job.notification().eventId(), job.lease()).update());
            assertEquals(1, expired);
        }
        assertEquals(Optional.empty(), delivery.claim());
        assertEquals(1, count("SELECT count(*) FROM operator_events WHERE state='exhausted' AND attempts=4 AND lease_id IS NULL"));
    }

    /** NFR-3: temporary failures are retried at most three times and a rejection never is. */
    @ParameterizedTest(name = "NFR-3 {0}")
    @CsvSource({
            "temporary failure is retried until delivered, 503 503 204, delivered, 3",
            "persistent failure stops after three retries, 503 503 503 503 204, exhausted, 4",
            "rejection is not retried, 409 204, exhausted, 1"})
    void retries(String name, String replies, String state, int attempts) throws Exception {
        manualMode();
        List<Integer> statuses = List.of(replies.split(" ")).stream().map(Integer::valueOf).toList();
        AtomicInteger calls = new AtomicInteger();
        HttpServer shop = serve((path, timestamp, signature, body) -> statuses.get(Math.min(calls.incrementAndGet(), statuses.size()) - 1));
        Registration input = registration();
        register(input, 201);
        decide(input, "confirmed", "immediate", 200);
        Workers worker = new Workers(List.of(delivery(url(shop))));
        worker.start();
        try {
            long deadline = System.nanoTime() + LIMIT.toNanos();
            while (count("SELECT count(*) FROM operator_events WHERE state='queued'") > 0) {
                assertTrue(System.nanoTime() < deadline, "the delivery did not finish");
                Thread.sleep(10);
            }
        } finally {
            worker.stop();
            shop.stop(0);
        }
        assertEquals(1, count("SELECT count(*) FROM operator_events WHERE state='" + state + "' AND attempts=" + attempts));
        assertEquals(attempts, calls.get());
    }

    @Test
    @DisplayName("NFR-3 parallel workers never share a job")
    void parallelClaims() throws Exception {
        manualMode();
        int jobs = 200;
        for (int i = 0; i < jobs; i++) {
            Registration input = registration();
            register(input, 201);
            decide(input, "confirmed", "immediate", 200);
        }
        Delivery delivery = delivery("http://127.0.0.1:1");
        ConcurrentLinkedQueue<Delivery.Job> claimed = new ConcurrentLinkedQueue<>();
        List<Thread> workers = java.util.stream.IntStream.range(0, 16).mapToObj(i -> Thread.ofPlatform().start(() -> {
            for (Optional<Delivery.Job> job = delivery.claim(); job.isPresent(); job = delivery.claim()) {
                claimed.add(job.get());
            }
        })).toList();
        for (Thread worker : workers) {
            worker.join();
        }
        Set<String> events = new HashSet<>();
        claimed.forEach(job -> events.add(job.notification().eventId()));
        assertEquals(jobs, claimed.size());
        assertEquals(jobs, events.size());
        assertTrue(claimed.stream().allMatch(job -> job.attempt() == 1));
    }

    private int count(String query) {
        return database.transact(LIMIT, sql -> sql.sql(query).query(Integer.class).single());
    }
}
