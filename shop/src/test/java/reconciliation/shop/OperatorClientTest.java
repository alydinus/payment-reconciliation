package reconciliation.shop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import reconciliation.common.Outbound;
import reconciliation.shop.OperatorClient.OperatorException;

/** 004 FR-5: the shop's validation of operator replies, against a loopback stub of the operator. */
class OperatorClientTest {

    private static final String SHOP_REF = "6a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
    private static final String PAYMENT_ID = "0b1c2d3e-4f50-4617-8829-3a4b5c6d7e8f";
    private static final String OWNER = "00000000-0000-4000-8000-000000000101";
    private static final String TOKEN = "service-test";

    private final CountDownLatch release = new CountDownLatch(1);
    private HttpServer server;
    private OperatorClient client;

    // What the stub answers, and what it saw.
    private volatile int status = 200;
    private volatile String reply = "{}";
    private volatile String location;
    private volatile boolean hold;
    private volatile String seenMethod;
    private volatile String seenUri;
    private volatile String seenAuthorization;
    private volatile String seenContentType;
    private volatile String seenBody;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", this::answer);
        server.start();
        client = new OperatorClient(new Outbound(), "http://127.0.0.1:" + server.getAddress().getPort(), TOKEN);
    }

    @AfterEach
    void stop() {
        release.countDown();
        server.stop(0);
    }

    private void answer(HttpExchange exchange) throws IOException {
        seenMethod = exchange.getRequestMethod();
        seenUri = exchange.getRequestURI().toString();
        seenAuthorization = exchange.getRequestHeaders().getFirst("Authorization");
        seenContentType = exchange.getRequestHeaders().getFirst("Content-Type");
        seenBody = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
        if (hold) {
            try {
                release.await();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        }
        byte[] body = reply.getBytes(StandardCharsets.UTF_8);
        if (location != null) {
            exchange.getResponseHeaders().add("Location", location);
        }
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, body.length == 0 ? -1 : body.length);
        exchange.getResponseBody().write(body);
        exchange.close();
    }

    private static String registration(String shopRef, String owner, long amount, String currency, String paymentId) {
        return "{\"shopRef\":\"" + shopRef + "\",\"shopperRef\":\"" + owner + "\",\"paymentId\":\"" + paymentId
                + "\",\"amountCents\":" + amount + ",\"currency\":\"" + currency + "\",\"status\":\"pending\"}";
    }

    private OperatorException rejectedRegistration(String body) {
        reply = body;
        return assertThrows(OperatorException.class, () -> client.register(SHOP_REF, "shopper", 1250));
    }

    @Test
    @DisplayName("001 FR-3 a matching registration reply gives the operator's payment ID")
    void registers() throws Exception {
        reply = registration(SHOP_REF, OWNER, 1250, "USD", PAYMENT_ID);
        assertEquals(PAYMENT_ID, client.register(SHOP_REF, "shopper", 1250));
        assertEquals("PUT", seenMethod);
        assertEquals("/payments/" + SHOP_REF, seenUri);
        assertEquals("Bearer " + TOKEN, seenAuthorization);
        assertEquals("application/json", seenContentType);
        assertEquals("{\"shopRef\":\"" + SHOP_REF + "\",\"shopperRef\":\"" + OWNER
                + "\",\"amountCents\":1250,\"currency\":\"USD\"}", seenBody);
    }

    @Test
    @DisplayName("001 FR-3 the other shopper is registered under its own identity")
    void registersOtherShopper() throws Exception {
        String other = "00000000-0000-4000-8000-000000000102";
        reply = registration(SHOP_REF, other, 300, "USD", PAYMENT_ID);
        assertEquals(PAYMENT_ID, client.register(SHOP_REF, "other", 300));
        assertTrue(seenBody.contains("\"shopperRef\":\"" + other + "\""), seenBody);
    }

    @Test
    @DisplayName("001 FR-3 a registration reply for another top-up is rejected")
    void wrongShopRef() {
        OperatorException error = rejectedRegistration(registration(
                "6a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4e", OWNER, 1250, "USD", PAYMENT_ID));
        assertEquals(0, error.status());
        assertEquals("registration reply does not match the request", error.getMessage());
    }

    @Test
    @DisplayName("001 FR-3 a registration reply for another owner is rejected")
    void wrongOwner() {
        assertEquals(0, rejectedRegistration(registration(
                SHOP_REF, "00000000-0000-4000-8000-000000000102", 1250, "USD", PAYMENT_ID)).status());
    }

    @Test
    @DisplayName("001 FR-3 a registration reply with another amount is rejected")
    void wrongAmount() {
        rejectedRegistration(registration(SHOP_REF, OWNER, 1251, "USD", PAYMENT_ID));
        rejectedRegistration(registration(SHOP_REF, OWNER, 0, "USD", PAYMENT_ID));
    }

    @ParameterizedTest
    @ValueSource(strings = {"EUR", "usd", ""})
    @DisplayName("001 FR-3 a registration reply in another currency is rejected")
    void wrongCurrency(String currency) {
        rejectedRegistration(registration(SHOP_REF, OWNER, 1250, currency, PAYMENT_ID));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "not-a-uuid", "0b1c2d3e-4f50-4617-8829-3a4b5c6d7e8"})
    @DisplayName("001 FR-3 a registration reply without a valid payment ID is rejected")
    void invalidPaymentId(String paymentId) {
        rejectedRegistration(registration(SHOP_REF, OWNER, 1250, "USD", paymentId));
    }

    @Test
    @DisplayName("001 FR-3 a registration reply with missing fields is rejected")
    void missingFields() {
        rejectedRegistration("{}");
        rejectedRegistration("{\"shopRef\":\"" + SHOP_REF + "\",\"amountCents\":1250}");
    }

    @Test
    @DisplayName("001 FR-3 a registration reply that is not the expected JSON is rejected")
    void malformedReply() {
        OperatorException error = rejectedRegistration("not json");
        assertEquals(0, error.status());
        assertEquals("operator request failed", error.getMessage());
        assertNotNull(error.getCause());
        rejectedRegistration(registration(SHOP_REF, OWNER, 1250, "USD", PAYMENT_ID).replace("}", ",\"extra\":1}"));
        rejectedRegistration("{\"shopRef\":\"" + SHOP_REF + "\",\"amountCents\":\"1250\"}");
        rejectedRegistration("");
    }

    @ParameterizedTest
    @ValueSource(ints = {400, 401, 404, 409, 500, 503})
    @DisplayName("001 FR-3 a rejected registration carries the operator's status")
    void rejectedStatus(int code) {
        status = code;
        OperatorException error = rejectedRegistration(registration(SHOP_REF, OWNER, 1250, "USD", PAYMENT_ID));
        assertEquals(code, error.status());
        assertEquals("operator request rejected", error.getMessage());
        assertNull(error.getCause());
    }

    @Test
    @DisplayName("001 FR-3 a redirect is not followed and counts as a rejection")
    void redirectNotFollowed() {
        status = 302;
        location = "/payments/" + SHOP_REF + "/elsewhere";
        assertEquals(302, rejectedRegistration(registration(SHOP_REF, OWNER, 1250, "USD", PAYMENT_ID)).status());
        assertEquals("/payments/" + SHOP_REF, seenUri);
    }

    @Test
    @DisplayName("001 FR-3 a reply larger than the limit is rejected")
    void oversizedReply() {
        String padding = "x".repeat(130 << 10);
        OperatorException error = rejectedRegistration(registration(SHOP_REF, OWNER, 1250, "USD", PAYMENT_ID)
                .replace("\"status\":\"pending\"", "\"status\":\"" + padding + "\""));
        assertEquals(0, error.status());
        assertInstanceOf(IOException.class, error.getCause());
    }

    @Test
    @DisplayName("001 FR-3 an unreachable operator gives no status")
    void unreachable() throws IOException {
        int port;
        try (ServerSocket closed = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            port = closed.getLocalPort();
        }
        OperatorClient away = new OperatorClient(new Outbound(), "http://127.0.0.1:" + port, TOKEN);
        OperatorException error = assertThrows(OperatorException.class, () -> away.register(SHOP_REF, "shopper", 1250));
        assertEquals(0, error.status());
        assertInstanceOf(IOException.class, error.getCause());
    }

    @Test
    @DisplayName("001 FR-3 a scan page is read with its cursor and bounds")
    void page() throws Exception {
        reply = "{\"payments\":[{\"shopRef\":\"x\"},{\"anything\":true}],\"next\":7,\"upper\":42}";
        OperatorClient.Page page = client.payments(3, 42, Duration.ofSeconds(1));
        assertEquals("GET", seenMethod);
        assertEquals("/payments?after=3&limit=" + Reconciler.PAGE_SIZE + "&upper=42", seenUri);
        assertEquals("Bearer " + TOKEN, seenAuthorization);
        assertEquals(2, page.payments().size());
        assertEquals(7, page.next());
        assertEquals(42, page.upper());
    }

    @Test
    @DisplayName("001 FR-3 a scan page without payments is accepted")
    void emptyPage() throws Exception {
        reply = "{\"next\":0,\"upper\":0}";
        assertNull(client.payments(0, 0, Duration.ofSeconds(1)).payments());
        reply = "{\"payments\":null,\"next\":0,\"upper\":0}";
        OperatorClient.Page page = client.payments(0, 0, Duration.ofSeconds(1));
        assertTrue(page.payments() == null || page.payments().isNull());
    }

    @ParameterizedTest
    @ValueSource(strings = {"{}", "\"many\"", "5", "true"})
    @DisplayName("001 FR-3 a scan page whose payments is not a list is rejected")
    void paymentsNotAList(String payments) {
        reply = "{\"payments\":" + payments + ",\"next\":1,\"upper\":1}";
        OperatorException error = assertThrows(OperatorException.class, () -> client.payments(0, 1, Duration.ofSeconds(1)));
        assertEquals(0, error.status());
        assertEquals("payments is not a list", error.getMessage());
    }

    @Test
    @DisplayName("001 FR-3 a malformed scan page is rejected")
    void malformedPage() {
        for (String body : new String[] {"[]", "{\"payments\":[],\"next\":\"1\",\"upper\":1}",
                "{\"payments\":[],\"next\":1,\"upper\":1,\"more\":true}", "{\"payments\":[]} {}"}) {
            reply = body;
            OperatorException error = assertThrows(OperatorException.class, () -> client.payments(0, 1, Duration.ofSeconds(1)),
                    body);
            assertEquals(0, error.status(), body);
        }
    }

    @Test
    @DisplayName("001 FR-3 a rejected scan request carries the operator's status")
    void rejectedPage() {
        status = 400;
        reply = "{\"error\":\"invalid_cursor\"}";
        assertEquals(400, assertThrows(OperatorException.class, () -> client.payments(9, 1, Duration.ofSeconds(1))).status());
    }

    @Test
    @DisplayName("001 FR-3 a scan request that outlives its time limit fails")
    void pageDeadline() {
        hold = true;
        reply = "{\"payments\":[],\"next\":0,\"upper\":0}";
        OperatorException error = assertThrows(OperatorException.class, () -> client.payments(0, 0, Duration.ofMillis(50)));
        assertEquals(0, error.status());
        assertInstanceOf(IOException.class, error.getCause());
    }
}
