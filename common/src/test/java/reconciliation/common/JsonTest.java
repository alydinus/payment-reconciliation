package reconciliation.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;

class JsonTest {

    record Sample(String name, long cents, Instant at) {
    }

    private static Sample read(String json) throws Json.InvalidJson {
        return Json.read(json.getBytes(StandardCharsets.UTF_8), Sample.class);
    }

    @Test
    @DisplayName("FR-1 known fields are read, whatever their case")
    void accepts() throws Json.InvalidJson {
        Sample expected = new Sample("a", 5, Instant.parse("2026-01-02T03:04:05.6Z"));
        assertEquals(expected, read("{\"name\":\"a\",\"cents\":5,\"at\":\"2026-01-02T04:04:05.6+01:00\"}"));
        assertEquals(expected, read("{\"Name\":\"a\",\"CENTS\":5,\"at\":\"2026-01-02T03:04:05.600Z\"}"));
        assertEquals(new Sample(null, 0, null), read("{\"cents\":null}"));
        assertEquals(new Sample(null, 0, null), read("null"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "[]", "5", "{", "{} {}", "{}x", "{\"other\":1}", "{\"cents\":\"5\"}", "{\"cents\":5.0}", "{\"cents\":5.5}",
            "{\"cents\":true}", "{\"cents\":\"\"}", "{\"cents\":9223372036854775808}", "{\"name\":5}", "{\"name\":true}", "{\"name\":{}}",
            "{\"at\":5}", "{\"at\":\"\"}", "{\"at\":\"yesterday\"}"})
    @DisplayName("FR-1 anything else is rejected instead of converted")
    void rejects(String json) {
        assertThrows(Json.InvalidJson.class, () -> read(json));
    }

    @Test
    @DisplayName("NFR-3 a body over the limit is rejected, not truncated")
    void limitsBodies() throws Json.InvalidJson {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.setContent("{}  ".getBytes(StandardCharsets.UTF_8));
        assertEquals(4, Json.body(request, 4).length);
        request.setContent("{}   ".getBytes(StandardCharsets.UTF_8));
        assertThrows(Json.InvalidJson.class, () -> Json.body(request, 4));
    }

    @ParameterizedTest
    @ValueSource(strings = {"null", "[]", "{\"a\":1}", "{} {}", "x"})
    @DisplayName("FR-5 a request without data accepts only nothing or an empty object")
    void requiresEmpty(String json) throws Json.InvalidJson {
        MockHttpServletRequest request = new MockHttpServletRequest();
        Json.requireEmpty(request);
        request.setContent("{}".getBytes(StandardCharsets.UTF_8));
        Json.requireEmpty(request);
        request.setContent(json.getBytes(StandardCharsets.UTF_8));
        assertThrows(Json.InvalidJson.class, () -> Json.requireEmpty(request));
    }

    @Test
    @DisplayName("FR-6 timestamps are written in UTC without padding")
    void writesTimestamps() {
        assertEquals("{\"at\":\"2026-01-02T03:04:05.6Z\"}",
                new String(Json.write(Map.of("at", Instant.parse("2026-01-02T03:04:05.600Z"))), StandardCharsets.UTF_8));
    }
}
