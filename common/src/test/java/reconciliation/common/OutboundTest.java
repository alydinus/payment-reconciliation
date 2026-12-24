package reconciliation.common;

import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.net.http.HttpRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class OutboundTest {

    @AfterEach
    void clearInterrupt() {
        Thread.interrupted();
    }

    @Test
    @DisplayName("an interrupt ends a call that waits for its reply")
    void interruptEndsCall() throws IOException {
        // Accepts connections but never answers.
        try (ServerSocket silent = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            HttpRequest request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + silent.getLocalPort())).build();
            Outbound outbound = new Outbound();
            Thread.currentThread().interrupt();
            assertThrows(InterruptedException.class, () -> outbound.send(request, Outbound.TIMEOUT, 100));
        }
    }
}
