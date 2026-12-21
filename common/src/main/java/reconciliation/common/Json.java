package reconciliation.common;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import tools.jackson.core.JacksonException;
import tools.jackson.core.JsonGenerator;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.MapperFeature;
import tools.jackson.databind.SerializationContext;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.ValueSerializer;
import tools.jackson.databind.cfg.CoercionAction;
import tools.jackson.databind.cfg.CoercionInputShape;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.module.SimpleModule;
import tools.jackson.databind.type.LogicalType;

/**
 * The strict JSON dialect of both services: one document, known fields only and no conversion
 * between types. Field names ignore case and a null counts as an absent value.
 */
public final class Json {

    private static final JsonMapper MAPPER = JsonMapper.builder()
            .enable(MapperFeature.ACCEPT_CASE_INSENSITIVE_PROPERTIES)
            .disable(MapperFeature.ALLOW_COERCION_OF_SCALARS)
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
            .disable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .withCoercionConfig(LogicalType.Textual, config -> config
                    .setCoercion(CoercionInputShape.Integer, CoercionAction.Fail)
                    .setCoercion(CoercionInputShape.Float, CoercionAction.Fail)
                    .setCoercion(CoercionInputShape.Boolean, CoercionAction.Fail))
            .addModule(new SimpleModule()
                    .addSerializer(Instant.class, new TimestampSerializer())
                    .addDeserializer(Instant.class, new TimestampDeserializer()))
            .build();
    private static final byte[] NO_FIELDS = {'{', '}'};

    private Json() {
    }

    public static final class InvalidJson extends Exception {
        private InvalidJson(Throwable cause) {
            super("invalid JSON", cause);
        }
    }

    /** Reads at most {@code limit} bytes. A longer body is an error, never a truncated value. */
    public static byte[] body(HttpServletRequest request, int limit) throws InvalidJson {
        byte[] raw;
        try {
            raw = request.getInputStream().readNBytes(limit + 1);
        } catch (IOException e) {
            throw new InvalidJson(e);
        }
        if (raw.length > limit) {
            throw new InvalidJson(null);
        }
        return raw;
    }

    public static <T> T read(HttpServletRequest request, int limit, Class<T> type) throws InvalidJson {
        return read(body(request, limit), type);
    }

    public static <T> T read(byte[] raw, Class<T> type) throws InvalidJson {
        try {
            T value = MAPPER.readValue(raw, type);
            return value == null ? MAPPER.readValue(NO_FIELDS, type) : value;
        } catch (JacksonException e) {
            throw new InvalidJson(e);
        }
    }

    public static <T> T convert(JsonNode node, Class<T> type) throws InvalidJson {
        try {
            return node.isNull() ? MAPPER.readValue(NO_FIELDS, type) : MAPPER.treeToValue(node, type);
        } catch (JacksonException e) {
            throw new InvalidJson(e);
        }
    }

    /** Accepts no body or an empty object, for requests that carry no data. */
    public static void requireEmpty(HttpServletRequest request) throws InvalidJson {
        byte[] raw = body(request, 4096);
        if (new String(raw, StandardCharsets.UTF_8).isBlank()) {
            return;
        }
        JsonNode node;
        try {
            node = MAPPER.readTree(raw);
        } catch (JacksonException e) {
            throw new InvalidJson(e);
        }
        if (!node.isObject() || !node.isEmpty()) {
            throw new InvalidJson(null);
        }
    }

    public static byte[] write(Object value) {
        return MAPPER.writeValueAsBytes(value);
    }

    private static final class TimestampSerializer extends ValueSerializer<Instant> {
        @Override
        public void serialize(Instant value, JsonGenerator out, SerializationContext context) {
            out.writeString(DateTimeFormatter.ISO_OFFSET_DATE_TIME.format(value.atOffset(ZoneOffset.UTC)));
        }
    }

    private static final class TimestampDeserializer extends ValueDeserializer<Instant> {
        @Override
        public Instant deserialize(JsonParser in, DeserializationContext context) {
            if (in.currentToken() == JsonToken.VALUE_STRING) {
                try {
                    return OffsetDateTime.parse(in.getString()).toInstant();
                } catch (DateTimeException e) {
                    // Reported below without repeating the value.
                }
            }
            return context.reportInputMismatch(Instant.class, "expected an RFC 3339 timestamp");
        }
    }
}
