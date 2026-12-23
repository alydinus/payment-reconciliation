package reconciliation.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/** 004 FR-4: the JSON error contract, called directly. The 500 path is reachable only here. */
class ErrorHandlerTest {

    private final ErrorHandler handler = new ErrorHandler();

    private static void assertReply(HttpStatus status, String code, ResponseEntity<byte[]> reply) {
        assertEquals(status.value(), reply.getStatusCode().value());
        assertEquals(MediaType.APPLICATION_JSON, reply.getHeaders().getContentType());
        assertNotNull(reply.getBody());
        assertEquals("{\"error\":\"" + code + "\"}", new String(reply.getBody(), StandardCharsets.UTF_8));
    }

    @Test
    @DisplayName("001 FR-1 a rejected request keeps its status and code")
    void rejected() {
        assertReply(HttpStatus.BAD_REQUEST, "invalid_amount",
                handler.rejected(new ApiException(HttpStatus.BAD_REQUEST, "invalid_amount")));
        assertReply(HttpStatus.UNAUTHORIZED, "unauthenticated",
                handler.rejected(new ApiException(HttpStatus.UNAUTHORIZED, "unauthenticated")));
        assertReply(HttpStatus.CONFLICT, "insufficient_funds",
                handler.rejected(new ApiException(HttpStatus.CONFLICT, "insufficient_funds")));
    }

    @Test
    @DisplayName("004 FR-4 an unknown path is not_found")
    void unknownPath() {
        assertReply(HttpStatus.NOT_FOUND, "not_found",
                handler.unknownPath(new NoHandlerFoundException("GET", "/nowhere", new HttpHeaders())));
        assertReply(HttpStatus.NOT_FOUND, "not_found",
                handler.unknownPath(new NoResourceFoundException(HttpMethod.GET, "/nowhere", "nowhere")));
    }

    @Test
    @DisplayName("004 FR-4 a wrong method is method_not_allowed and names the allowed ones")
    void wrongMethod() {
        ResponseEntity<byte[]> reply = handler.wrongMethod(
                new HttpRequestMethodNotSupportedException("DELETE", List.of("GET", "POST")));
        assertReply(HttpStatus.METHOD_NOT_ALLOWED, "method_not_allowed", reply);
        assertEquals(Set.of(HttpMethod.GET, HttpMethod.POST), reply.getHeaders().getAllow());
    }

    @Test
    @DisplayName("004 FR-4 a wrong method without known alternatives is still method_not_allowed")
    void wrongMethodWithoutAlternatives() {
        ResponseEntity<byte[]> reply = handler.wrongMethod(new HttpRequestMethodNotSupportedException("PATCH"));
        assertReply(HttpStatus.METHOD_NOT_ALLOWED, "method_not_allowed", reply);
        assertTrue(reply.getHeaders().getAllow().isEmpty());
    }

    @Test
    @DisplayName("001 NFR-2 a storage failure is storage_unavailable without its details")
    void storage() {
        ResponseEntity<byte[]> reply = handler.storage(new DataAccessResourceFailureException("value 1250 for shopper"));
        assertReply(HttpStatus.SERVICE_UNAVAILABLE, "storage_unavailable", reply);
        assertReply(HttpStatus.SERVICE_UNAVAILABLE, "storage_unavailable",
                handler.storage(new CannotCreateTransactionException("no connection")));
        assertReply(HttpStatus.SERVICE_UNAVAILABLE, "storage_unavailable",
                handler.storage(new DataIntegrityViolationException("duplicate key")));
        assertEquals(Replies.storageUnavailable().getStatusCode(), reply.getStatusCode());
    }

    @Test
    @DisplayName("001 NFR-4 an unexpected failure is internal_error without its details")
    void unexpected() {
        assertReply(HttpStatus.INTERNAL_SERVER_ERROR, "internal_error",
                handler.unexpected(new IllegalStateException("secret detail")));
    }
}
