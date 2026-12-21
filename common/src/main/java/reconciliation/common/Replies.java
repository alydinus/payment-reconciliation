package reconciliation.common;

import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

/** Builds responses in the shared JSON dialect. */
public final class Replies {

    private Replies() {
    }

    public static ResponseEntity<byte[]> json(HttpStatusCode status, Object body) {
        return ResponseEntity.status(status).contentType(MediaType.APPLICATION_JSON).body(Json.write(body));
    }

    /** Sends a document that PostgreSQL already built. */
    public static ResponseEntity<byte[]> document(String json) {
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).body(json.getBytes(StandardCharsets.UTF_8));
    }

    public static ResponseEntity<byte[]> error(HttpStatusCode status, String code) {
        return json(status, Map.of("error", code));
    }

    public static ResponseEntity<byte[]> storageUnavailable() {
        return error(HttpStatus.SERVICE_UNAVAILABLE, "storage_unavailable");
    }
}
