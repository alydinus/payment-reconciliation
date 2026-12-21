package reconciliation.common;

import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.TransactionException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.NoHandlerFoundException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/** Every error leaves as {@code {"error": code}}. Details stay in the log. */
@RestControllerAdvice
public class ErrorHandler {

    private static final Logger log = LoggerFactory.getLogger(ErrorHandler.class);

    @ExceptionHandler
    ResponseEntity<byte[]> rejected(ApiException e) {
        return Replies.error(e.status(), e.getMessage());
    }

    @ExceptionHandler({DataAccessException.class, TransactionException.class})
    ResponseEntity<byte[]> storage(RuntimeException e) {
        // The message can quote statement values, so only the kind of failure is logged.
        log.warn("storage failure {}", e.getClass().getSimpleName());
        return Replies.storageUnavailable();
    }

    @ExceptionHandler({NoHandlerFoundException.class, NoResourceFoundException.class})
    ResponseEntity<byte[]> unknownPath(Exception e) {
        return Replies.error(HttpStatus.NOT_FOUND, "not_found");
    }

    @ExceptionHandler
    ResponseEntity<byte[]> wrongMethod(HttpRequestMethodNotSupportedException e) {
        return ResponseEntity.status(HttpStatus.METHOD_NOT_ALLOWED).headers(e.getHeaders())
                .contentType(MediaType.APPLICATION_JSON).body(Json.write(Map.of("error", "method_not_allowed")));
    }

    @ExceptionHandler
    ResponseEntity<byte[]> unexpected(Exception e) {
        log.error("unhandled request failure", e);
        return Replies.error(HttpStatus.INTERNAL_SERVER_ERROR, "internal_error");
    }
}
