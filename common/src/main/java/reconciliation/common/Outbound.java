package reconciliation.common;

import java.io.IOException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/** HTTP calls to the other service, bounded in time and response size. Redirects are not followed. */
public final class Outbound {

    public static final Duration TIMEOUT = Duration.ofSeconds(2);

    private final HttpClient client = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .followRedirects(HttpClient.Redirect.NEVER)
            .connectTimeout(TIMEOUT)
            .build();

    /**
     * A request's own timeout ends when the headers arrive, so the whole exchange is timed here.
     * A response larger than {@code maxBytes} is an error.
     */
    public HttpResponse<byte[]> send(HttpRequest request, Duration limit, int maxBytes) throws IOException, InterruptedException {
        long millis = Math.max(1, Math.min(limit.toMillis(), TIMEOUT.toMillis()));
        CompletableFuture<HttpResponse<byte[]>> exchange = client.sendAsync(request,
                HttpResponse.BodyHandlers.limiting(HttpResponse.BodyHandlers.ofByteArray(), maxBytes));
        try {
            return exchange.get(millis, TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            exchange.cancel(true);
            throw new IOException("request timed out", e);
        } catch (InterruptedException e) {
            exchange.cancel(true);
            throw e;
        } catch (ExecutionException e) {
            throw new IOException("request failed", e.getCause());
        }
    }
}
