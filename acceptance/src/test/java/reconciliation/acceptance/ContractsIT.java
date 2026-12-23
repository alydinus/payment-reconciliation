package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static reconciliation.acceptance.Fixture.FIRST_ORDER;
import static reconciliation.acceptance.Fixture.event;
import static reconciliation.acceptance.Fixture.key;
import static reconciliation.acceptance.Fixture.uuid;
import static reconciliation.acceptance.Fixture.with;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import reconciliation.acceptance.Views.Issue;
import tools.jackson.databind.JsonNode;

/** The rejection replies and the JSON error contract of both running services. */
@EnabledIfEnvironmentVariable(named = TestDatabase.VARIABLE, matches = ".+")
class ContractsIT {

    private static final HttpClient HTTP = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(2)).build();

    @Test
    @DisplayName("FR-1 FR-2 FR-4 NFR-4 004 FR-4 the shop rejects malformed requests and notifications")
    void shopRejections() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            requireUnknownPathAndMethod(f.shopUrl, "/api/account", "GET");

            Client anonymous = new Client();
            send(anonymous, f.shopUrl + "/login", "{\"username\":", Map.of()).expectError(400, "invalid_input");
            send(anonymous, f.shopUrl + "/login", "{\"username\":\"shopper\",\"password\":1}", Map.of())
                    .expectError(400, "invalid_input");

            f.startTopUp("{\"amountCents\":", key(uuid())).expectError(400, "invalid_input");
            f.startTopUp("{\"amountCents\":\"500\"}", key(uuid())).expectError(400, "invalid_input");
            f.startTopUp("{\"amountCents\":500}", key("not-a-key")).expectError(400, "invalid_input");
            f.startTopUp("{\"amountCents\":500}", Map.of()).expectError(400, "invalid_input");

            f.pay(f.shopper, "not-an-order", uuid()).expectError(400, "invalid_input");
            f.pay(f.shopper, FIRST_ORDER, "not-a-key").expectError(400, "invalid_input");
            f.shopper.send("POST", f.shopUrl + "/api/orders/" + FIRST_ORDER + "/pay", bytes("{\"x\":1}"), key(uuid()))
                    .expectError(400, "invalid_input");
            f.shopper.send("POST", f.shopUrl + "/api/orders/" + FIRST_ORDER + "/pay", bytes("{"), key(uuid()))
                    .expectError(400, "invalid_input");

            send(f.admin, f.shopUrl + "/api/reconciliations", "{\"now\":true}", Map.of()).expectError(400, "invalid_input");
            send(f.admin, f.shopUrl + "/api/reconciliations", "[", Map.of()).expectError(400, "invalid_input");
            f.admin.get(f.shopUrl + "/api/reconciliations/not-a-run").expectError(400, "invalid_input");
            f.admin.get(f.shopUrl + "/api/reconciliations/" + uuid()).expectError(404, "run_not_found");
            assertEquals(0, f.runs().totalRuns(), "a rejected start created a run");

            Map<String, Object> payment = f.missed(500);
            byte[] valid = Client.JSON.writeValueAsBytes(event(payment));
            String now = Long.toString(Instant.now().getEpochSecond());
            String webhook = f.shopUrl + "/webhooks/operator";
            Client operator = new Client();
            operator.send("POST", webhook, new byte[(16 << 10) + 1], Map.of()).expectError(400, "invalid_body");
            operator.send("POST", webhook, valid, Map.of("X-Timestamp", now)).expectError(401, "invalid_signature");
            operator.send("POST", webhook, valid, Map.of("X-Signature", Fixture.hmac(ServiceProcess.SECRET, now + "." + text(valid))))
                    .expectError(401, "invalid_signature");
            f.notifyRaw(operator, valid, "soon").expectError(401, "invalid_signature");
            f.notifyRaw(operator, bytes("{\"eventId\":"), now).expectError(400, "invalid_event");
            f.notifyRaw(operator, json(with(event(payment), "refund", true)), now).expectError(400, "invalid_event");
            f.notifyRaw(operator, json(with(payment, "eventId", "not-an-event")), now).expectError(400, "invalid_event");
            f.notifyRaw(operator, json(payment), now).expectError(400, "invalid_event");
            f.notifyRaw(operator, json(with(event(payment), "updatedAt", "yesterday")), now).expectError(400, "invalid_event");
            f.notifyRaw(operator, json(with(event(payment), "updatedAt", 1700000000)), now).expectError(400, "invalid_event");
            f.requireBalance(0);

            // A well-formed notification with a status the shop does not know is refused and reported.
            f.notify(operator, event(with(payment, "status", "refunded"))).expectError(409, "invalid_status");
            List<Issue> issues = f.runs().notificationIssues();
            assertEquals(List.of("invalid_status"), issues.stream().map(Issue::reason).toList());
            assertEquals(payment.get("shopRef"), issues.getFirst().shopRef());
            f.requireBalance(0);

            f.notifyRaw(operator, valid, now).expect(204);
            f.requireBalance(500);
        }
    }

    @Test
    @DisplayName("FR-7 NFR-4 004 FR-4 the operator rejects malformed requests and foreign sign-ins")
    void operatorRejections() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            requireUnknownPathAndMethod(f.operatorUrl, "/demo/mode", "POST");

            Client visitor = new Client();
            String login = f.operatorUrl + "/login";
            send(visitor, login, "{\"username\":\"admin\"", Map.of()).expectError(400, "invalid_input");
            send(visitor, login, "{\"username\":\"admin\",\"password\":\"wrong\"}", Map.of()).expectError(401, "unauthorized");
            send(visitor, login, "{\"username\":\"root\",\"password\":\"" + ServiceProcess.PASSWORD + "\"}", Map.of())
                    .expectError(401, "unauthorized");
            send(visitor, login, "{\"username\":\"admin\",\"password\":\"" + ServiceProcess.PASSWORD + "\"}",
                    Map.of("Sec-Fetch-Site", "cross-site")).expectError(403, "forbidden");
            visitor.get(f.operatorUrl + "/demo/payments").expectError(401, "unauthorized");
            send(visitor, login, "{\"username\":\"admin\",\"password\":\"" + ServiceProcess.PASSWORD + "\"}",
                    Map.of("Sec-Fetch-Site", "same-origin")).expect(204);
            visitor.get(f.operatorUrl + "/demo/payments").expect(200);

            Client admin = f.operatorAdmin;
            send(admin, f.operatorUrl + "/demo/mode", "{\"mode\":\"sideways\"}", Map.of()).expectError(400, "invalid_mode");
            send(admin, f.operatorUrl + "/demo/mode", "{\"mode\":", Map.of()).expectError(400, "invalid_input");
            send(admin, f.operatorUrl + "/demo/mode", "{\"mode\":\"auto\"}", Map.of("Sec-Fetch-Site", "cross-site"))
                    .expectError(403, "forbidden");

            String shopRef = f.topUp(300).id();
            String decide = f.operatorUrl + "/demo/payments/" + shopRef;
            send(admin, decide, "{\"status\":\"maybe\",\"delivery\":\"immediate\"}", Map.of()).expectError(400, "invalid_input");
            send(admin, decide, "{\"status\":\"confirmed\",\"delivery\":\"later\"}", Map.of()).expectError(400, "invalid_delivery");
            send(admin, decide, "{\"status\":\"confirmed\"}", Map.of()).expectError(400, "invalid_delivery");
            send(admin, decide, "[", Map.of()).expectError(400, "invalid_input");
            send(admin, f.operatorUrl + "/demo/payments/NOT-A-REF", "{\"status\":\"confirmed\",\"delivery\":\"immediate\"}", Map.of())
                    .expectError(400, "invalid_input");
            assertEquals("pending", f.payment(shopRef).get("status"), "a rejected decision changed the payment");

            Map<String, String> service = Map.of("Authorization", "Bearer " + ServiceProcess.TOKEN);
            String other = uuid();
            String register = f.operatorUrl + "/payments/" + other;
            String shopper = (String) f.payment(shopRef).get("shopperRef");
            admin.send("PUT", register, bytes("{\"shopperRef\":"), service).expectError(400, "invalid_input");
            admin.send("PUT", register, bytes("{\"shopRef\":\"" + shopRef + "\",\"shopperRef\":\"" + shopper
                    + "\",\"amountCents\":300,\"currency\":\"USD\"}"), service).expectError(400, "invalid_input");
            admin.send("PUT", register, bytes("{\"shopperRef\":\"" + shopper + "\",\"amountCents\":300,\"currency\":\"EUR\"}"), service)
                    .expectError(400, "invalid_input");
            admin.send("PUT", register, bytes("{\"shopperRef\":\"" + shopper + "\",\"amountCents\":300,\"currency\":\"USD\"}"), Map.of())
                    .expectError(401, "unauthorized");
            assertEquals(0, f.operatorDatabase.count("SELECT count(*) FROM operator_payments WHERE shop_ref=?::uuid", other));
            admin.send("PUT", register, bytes("{\"shopperRef\":\"" + shopper + "\",\"amountCents\":300,\"currency\":\"USD\"}"), service)
                    .expect(201);
        }
    }

    @Test
    @DisplayName("NFR-2 004 FR-4 the operator answers storage_unavailable while its database fails")
    void operatorStorage() {
        try (Fixture f = new Fixture()) {
            f.manualMode();
            f.operatorDatabase.sql().sql("""
                    CREATE FUNCTION reject_mode_change() RETURNS trigger LANGUAGE plpgsql AS $$
                    BEGIN RAISE EXCEPTION 'injected operator fault'; END $$""").update();
            f.operatorDatabase.sql().sql("""
                    CREATE TRIGGER reject_mode_change BEFORE UPDATE ON operator_config
                    FOR EACH ROW EXECUTE FUNCTION reject_mode_change()""").update();
            f.operatorAdmin.post(f.operatorUrl + "/demo/mode", Map.of("mode", "auto")).expectError(503, "storage_unavailable");
            f.operatorDatabase.sql().sql("DROP TRIGGER reject_mode_change ON operator_config").update();
            f.operatorAdmin.post(f.operatorUrl + "/demo/mode", Map.of("mode", "manual")).expect(200);

            // A real outage (terminated connections) is not tested here: Spring logs ERROR when the rollback of a
            // killed transaction fails, which the clean-log rule rightly forbids. See docs/COVERAGE.md.
            f.operatorAdmin.get(f.operatorUrl + "/demo/payments").expect(200);
        }
    }

    /** An unknown path is a JSON 404 and a known path with the wrong method a JSON 405 that names the allowed one. */
    private static void requireUnknownPathAndMethod(String base, String path, String allowed) {
        HttpResponse<String> missing = raw("GET", base + "/no-such-path-" + uuid());
        assertEquals(404, missing.statusCode());
        assertEquals("not_found", Client.JSON.readTree(missing.body()).path("error").asString(""), missing.body());
        assertTrue(missing.headers().firstValue("Content-Type").orElse("").startsWith("application/json"));

        HttpResponse<String> wrong = raw("DELETE", base + path);
        assertEquals(405, wrong.statusCode(), wrong.body());
        JsonNode body = Client.JSON.readTree(wrong.body());
        assertEquals("method_not_allowed", body.path("error").asString(""), wrong.body());
        assertTrue(wrong.headers().firstValue("Allow").orElse("").contains(allowed), "Allow: " + wrong.headers().map());
    }

    private static HttpResponse<String> raw(String method, String url) {
        try {
            return HTTP.send(HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10))
                    .method(method, HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new IllegalStateException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }

    private static Client.Reply send(Client client, String url, String body, Map<String, String> headers) {
        return client.send("POST", url, bytes(body), headers);
    }

    private static byte[] bytes(String text) {
        return text.getBytes(StandardCharsets.UTF_8);
    }

    private static String text(byte[] raw) {
        return new String(raw, StandardCharsets.UTF_8);
    }

    private static byte[] json(Object value) {
        return Client.JSON.writeValueAsBytes(value);
    }
}
