package reconciliation.shop;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Locale;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** 004 FR-5: identifiers as they appear in URLs, headers and operator records. */
class ReferencesTest {

    private static final String ID = "3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f";

    @Test
    @DisplayName("001 FR-1 a UUID is accepted in lower and upper case")
    void acceptsUuids() {
        assertTrue(References.isUuid(ID));
        assertTrue(References.isUuid(ID.toUpperCase(Locale.ROOT)));
        assertTrue(References.isUuid("00000000-0000-0000-0000-000000000000"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6", "3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f0",
            " 3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f", "3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f\n",
            "3f2a9c1e7b4d4e8a9c0f1a2b3c4d5e6f", "{3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f}",
            "3f2a9c1g-7b4d-4e8a-9c0f-1a2b3c4d5e6f", "3f2a9c1e_7b4d-4e8a-9c0f-1a2b3c4d5e6f", "not-a-uuid"})
    @DisplayName("001 FR-1 anything that is not exactly a UUID is rejected")
    void rejectsOthers(String value) {
        assertFalse(References.isUuid(value));
        assertEquals("", References.orEmpty(value));
    }

    @Test
    @DisplayName("001 FR-1 a missing identifier is not a UUID")
    void rejectsNull() {
        assertFalse(References.isUuid(null));
        assertEquals("", References.orEmpty(null));
    }

    @Test
    @DisplayName("001 FR-1 a UUID is kept as it is")
    void keepsUuids() {
        assertEquals(ID, References.orEmpty(ID));
        assertEquals(ID.toUpperCase(Locale.ROOT), References.orEmpty(ID.toUpperCase(Locale.ROOT)));
    }

    @Test
    @DisplayName("001 FR-3 each seeded shopper has its own operator identity")
    void shoppers() {
        assertEquals("00000000-0000-4000-8000-000000000101", References.shopper("shopper"));
        assertEquals("00000000-0000-4000-8000-000000000102", References.shopper("other"));
        assertTrue(References.isUuid(References.shopper("shopper")));
    }
}
