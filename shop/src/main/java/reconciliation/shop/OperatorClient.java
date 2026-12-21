package reconciliation.shop;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import reconciliation.common.Json;
import reconciliation.common.Outbound;
import tools.jackson.databind.JsonNode;

/** The shop's view of the operator's API. Every failure is an {@link OperatorException}. */
final class OperatorClient {

    /** Payments stay undecoded, so that one malformed record cannot hide the others. */
    record Page(JsonNode payments, long next, long upper) {
    }

    static final class OperatorException extends Exception {
        private final int status;

        private OperatorException(int status, String message, Throwable cause) {
            super(message, cause);
            this.status = status;
        }

        /** The operator's status, or 0 when there was no usable response. */
        int status() {
            return status;
        }
    }

    private static final int MAX_BYTES = 128 << 10;

    private final Outbound outbound;
    private final String baseUrl;
    private final String token;

    OperatorClient(Outbound outbound, String baseUrl, String token) {
        this.outbound = outbound;
        this.baseUrl = baseUrl;
        this.token = token;
    }

    /** Creates the payment or returns the existing one. Returns the operator's payment ID. */
    String register(String shopRef, String username, long amountCents) throws OperatorException, InterruptedException {
        String owner = References.shopper(username);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("shopRef", shopRef);
        body.put("shopperRef", owner);
        body.put("amountCents", amountCents);
        body.put("currency", "USD");
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create(baseUrl + "/payments/" + shopRef))
                .header("Content-Type", "application/json")
                .PUT(HttpRequest.BodyPublishers.ofByteArray(Json.write(body)));
        ObservedPayment payment = send(request, Outbound.TIMEOUT, ObservedPayment.class);
        if (!payment.shopRef().equals(shopRef) || !payment.shopperRef().equals(owner) || payment.amountCents() != amountCents
                || !payment.currency().equals("USD") || !References.isUuid(payment.paymentId())) {
            throw new OperatorException(0, "registration reply does not match the request", null);
        }
        return payment.paymentId();
    }

    Page payments(long after, long upper, Duration limit) throws OperatorException, InterruptedException {
        URI uri = URI.create(baseUrl + "/payments?after=" + after + "&limit=" + Reconciler.PAGE_SIZE + "&upper=" + upper);
        Page page = send(HttpRequest.newBuilder(uri).GET(), limit, Page.class);
        if (page.payments() != null && !page.payments().isNull() && !page.payments().isArray()) {
            throw new OperatorException(0, "payments is not a list", null);
        }
        return page;
    }

    private <T> T send(HttpRequest.Builder request, Duration limit, Class<T> type) throws OperatorException, InterruptedException {
        try {
            HttpResponse<byte[]> response = outbound.send(
                    request.header("Authorization", "Bearer " + token).build(), limit, MAX_BYTES);
            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                throw new OperatorException(response.statusCode(), "operator request rejected", null);
            }
            return Json.read(response.body(), type);
        } catch (IOException | Json.InvalidJson e) {
            throw new OperatorException(0, "operator request failed", e);
        }
    }
}
