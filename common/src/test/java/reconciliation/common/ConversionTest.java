package reconciliation.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.time.Instant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.json.JsonMapper;

/** 004 FR-4: operator timestamps and database URL forms the other tests do not reach. */
class ConversionTest {

    record Stamp(Instant at) {
    }

    private static final JsonMapper TREE = JsonMapper.builder().build();

    @Test
    @DisplayName("FR-3 an operator timestamp with any offset is read as the same instant")
    void timestamps() throws Json.InvalidJson {
        Instant expected = Instant.parse("2026-12-23T04:00:00Z");
        assertEquals(expected, Json.convert(TREE.readTree("{\"at\":\"2026-12-23T04:00:00Z\"}"), Stamp.class).at());
        assertEquals(expected, Json.convert(TREE.readTree("{\"at\":\"2026-12-23T10:00:00+06:00\"}"), Stamp.class).at());
        assertNull(Json.convert(TREE.readTree("null"), Stamp.class).at());
    }

    @ParameterizedTest
    @ValueSource(strings = {"\"yesterday\"", "\"2026-12-23 04:00:00\"", "\"2026-12-23T04:00:00\"", "1766462400", "true", "[]"})
    @DisplayName("FR-2 FR-3 anything but an RFC 3339 timestamp is rejected, not guessed")
    void rejectsTimestamps(String value) {
        assertThrows(Json.InvalidJson.class, () -> Json.convert(TREE.readTree("{\"at\":" + value + "}"), Stamp.class));
    }

    @Test
    @DisplayName("NFR-4 the postgresql scheme, a default database, an explicit port and no password are accepted")
    void databaseUrlForms() {
        DatabaseUrl bare = DatabaseUrl.parse("postgresql://shop@db");
        assertEquals("shop", bare.username());
        assertEquals("", bare.password());
        assertEquals("jdbc:postgresql://db:5432/shop?connectTimeout=3&socketTimeout=40&tcpKeepAlive=true", bare.jdbcUrl());

        DatabaseUrl slash = DatabaseUrl.parse("postgres://shop:pw@db:6543/");
        assertEquals("jdbc:postgresql://db:6543/shop?connectTimeout=3&socketTimeout=40&tcpKeepAlive=true", slash.jdbcUrl());
        assertEquals("pw", slash.password());
    }
}
