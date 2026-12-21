package reconciliation.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Duration;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

class SettingsTest {

    @ParameterizedTest
    @CsvSource({"2s,2000", "500ms,500", "1m30s,90000", "1.5s,1500", ".5s,500", "1h,3600000"})
    @DisplayName("FR-7 the automatic delay accepts the documented units")
    void durations(String value, long millis) {
        assertEquals(Duration.ofMillis(millis), new Settings(Map.of("D", value)).positiveDuration("D", Duration.ZERO));
    }

    @ParameterizedTest
    @ValueSource(strings = {"2", "s", "-1s", "0s", "2 s", "2s later", "1d"})
    void rejectsDurations(String value) {
        assertThrows(IllegalStateException.class, () -> new Settings(Map.of("D", value)).positiveDuration("D", Duration.ZERO));
    }

    @Test
    void requiredValues() {
        Settings settings = new Settings(Map.of("URL", "http://shop:8080//", "EMPTY", ""));
        assertEquals("http://shop:8080", settings.requiredUrl("URL"));
        assertEquals("missing configuration EMPTY",
                assertThrows(IllegalStateException.class, () -> settings.required("EMPTY")).getMessage());
    }

    @Test
    void listenAddresses() {
        assertNull(ListenAddress.parse(":8080").host());
        assertEquals(8080, ListenAddress.parse(":8080").port());
        assertTrue(ListenAddress.parse("127.0.0.1:9").host().isLoopbackAddress());
        assertTrue(ListenAddress.parse("[::1]:9").host().isLoopbackAddress());
        for (String invalid : new String[] {"8080", ":", ":x", ":70000"}) {
            assertThrows(IllegalStateException.class, () -> ListenAddress.parse(invalid), invalid);
        }
    }

    @Test
    @DisplayName("NFR-4 a database URL never leaks its password")
    void databaseUrls() {
        DatabaseUrl url = DatabaseUrl.parse("postgres://shop:p%40s+s@db/shop?sslmode=disable&search_path=test");
        assertEquals("shop", url.username());
        assertEquals("p@s+s", url.password());
        assertTrue(url.jdbcUrl().startsWith("jdbc:postgresql://db:5432/shop?"), url.jdbcUrl());
        assertTrue(url.jdbcUrl().endsWith("&sslmode=disable&currentSchema=test"), url.jdbcUrl());
        assertFalse(url.toString().contains("p@s"));
        for (String invalid : new String[] {"mysql://u:secret@db/x", "postgres://db/x", "u:secret@db", "postgres://u:sec ret@db/x"}) {
            IllegalStateException error = assertThrows(IllegalStateException.class, () -> DatabaseUrl.parse(invalid));
            assertEquals("invalid configuration DATABASE_URL", error.getMessage());
            assertNull(error.getCause());
        }
    }
}
