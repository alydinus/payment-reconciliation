package reconciliation.acceptance;

import static org.junit.jupiter.api.Assertions.fail;

import java.io.IOException;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** One browser-like visitor with its own cookies and connections. */
final class Client {

    static final JsonMapper JSON = JsonMapper.builder()
            .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .disable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES).build();

    /** @param failure set when no complete response arrived, in which case the status is 0 */
    record Reply(int status, byte[] body, IOException failure) {

        Reply expect(int expected) {
            if (status != expected) {
                fail("expected HTTP " + expected + ", got " + status + " " + text() + (failure == null ? "" : " " + failure));
            }
            return this;
        }

        Reply expectError(int expected, String code) {
            expect(expected);
            if (!json().path("error").asString("").equals(code)) {
                fail("expected error " + code + ", got " + text());
            }
            return this;
        }

        <T> T as(Class<T> type) {
            return JSON.readValue(body, type);
        }

        JsonNode json() {
            return JSON.readTree(body);
        }

        String text() {
            return new String(body, StandardCharsets.UTF_8);
        }
    }

    private final HttpClient http = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .cookieHandler(new CookieManager(null, CookiePolicy.ACCEPT_ALL))
            .connectTimeout(Duration.ofSeconds(2)).build();

    Reply get(String url) {
        return send("GET", url, null, Map.of());
    }

    Reply post(String url, Object body) {
        return send("POST", url, body == null ? null : JSON.writeValueAsBytes(body), Map.of());
    }

    Reply send(String method, String url, byte[] body, Map<String, String> headers) {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json")
                .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(body));
        headers.forEach(request::setHeader);
        try {
            HttpResponse<byte[]> response = http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
            return new Reply(response.statusCode(), response.body(), null);
        } catch (IOException e) {
            return new Reply(0, new byte[0], e);
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }
}
