package reconciliation.common;

import org.springframework.http.HttpStatus;

/** Ends a request with a status and a stable error code. */
public final class ApiException extends RuntimeException {

    private final HttpStatus status;

    public ApiException(HttpStatus status, String code) {
        super(code, null, false, false);
        this.status = status;
    }

    public HttpStatus status() {
        return status;
    }
}
